use axum::{
    extract::{Path, Query, State},
    http::{header, StatusCode},
    response::{
        sse::{Event, KeepAlive, Sse},
        IntoResponse,
    },
    Json,
};
use base64::Engine as _;
use dramatis_core::acl::Role;
use dramatis_core::theater::TheaterWorkspace;
use dramatis_machina::{AdvancedDiceParser, DiceEngine};
use dramatis_orchestrator::{OrchestratorEngine, WorkflowRequest};
use dramatis_rag::{ArchivistVerdict, Citation};
use dramatis_stage::{SessionEventLogger, SessionLogEntry};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::{Path as StdPath, PathBuf};
use std::sync::{Arc, Mutex, OnceLock};
use tokio::sync::broadcast;

use crate::{normalize_theater_dir, AppState};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct VttCombatant {
    pub id: String,
    pub name: String,
    pub kind: String, // "pc" | "npc" | "creature"
    pub initiative: i32,
    pub physical_damage: i32,
    pub physical_max: i32,
    pub stun_damage: i32,
    pub stun_max: i32,
    pub edge_or_bonus: i32,
    pub conditions: Vec<String>,
}

impl Default for VttCombatant {
    fn default() -> Self {
        Self {
            id: String::new(),
            name: String::new(),
            kind: "pc".to_string(),
            initiative: 0,
            physical_damage: 0,
            physical_max: 10,
            stun_damage: 0,
            stun_max: 10,
            edge_or_bonus: 0,
            conditions: Vec::new(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct VttClock {
    pub id: String,
    pub title: String,
    pub segments: u32, // 4 | 6 | 8 | 12
    pub filled: u32,
    pub color: String, // "gold" | "coral" | "cobalt" | "violet"
}

impl Default for VttClock {
    fn default() -> Self {
        Self {
            id: String::new(),
            title: String::new(),
            segments: 6,
            filled: 0,
            color: "coral".to_string(),
        }
    }
}

fn default_round_one() -> u32 {
    1
}

fn default_session_number() -> u32 {
    1
}

fn default_board_mode() -> String {
    "journal".to_string()
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct VttTacticalZone {
    pub id: String,
    pub title: String,
    pub description: String,
    pub tags: Vec<String>,
    pub occupant_ids: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct VttMapToken {
    pub id: String,
    pub name: String,
    pub kind: String, // "pc" | "npc" | "creature"
    pub x: f64,       // 0..100 normalized %
    pub y: f64,       // 0..100 normalized %
    pub color: String,
}

impl Default for VttMapToken {
    fn default() -> Self {
        Self {
            id: String::new(),
            name: String::new(),
            kind: "pc".to_string(),
            x: 50.0,
            y: 50.0,
            color: "#10b981".to_string(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct VttSession {
    pub id: String,
    pub campaign_name: String,
    #[serde(default = "default_session_number")]
    pub session_number: u32,
    pub title: String,
    pub scene_title: String,
    pub status: String, // "active" | "archived"
    pub participant_ids: Vec<String>,
    pub created_at: String,
    pub updated_at: String,
    pub events_count: usize,
    #[serde(default = "default_round_one")]
    pub initiative_round: u32,
    pub active_turn_index: usize,
    pub combatants: Vec<VttCombatant>,
    pub clocks: Vec<VttClock>,
    #[serde(default = "default_board_mode")]
    pub board_mode: String, // "journal" | "zones" | "map"
    pub zones: Vec<VttTacticalZone>,
    pub map_image_file: Option<String>,
    pub tokens: Vec<VttMapToken>,
    pub fog_cells: Vec<String>, // covered "row,col" on 8x6 fog grid
}

impl Default for VttSession {
    fn default() -> Self {
        Self {
            id: String::new(),
            campaign_name: String::new(),
            session_number: 1,
            title: String::new(),
            scene_title: String::new(),
            status: "active".to_string(),
            participant_ids: Vec::new(),
            created_at: String::new(),
            updated_at: String::new(),
            events_count: 0,
            initiative_round: 1,
            active_turn_index: 0,
            combatants: Vec::new(),
            clocks: Vec::new(),
            board_mode: "journal".to_string(),
            zones: Vec::new(),
            map_image_file: None,
            tokens: Vec::new(),
            fog_cells: Vec::new(),
        }
    }
}

#[derive(Deserialize)]
pub struct UploadVttMapRequest {
    pub file_name: String,
    pub data_base64: String,
}

#[derive(Deserialize)]
pub struct CreateVttSessionRequest {
    #[serde(default)]
    pub campaign_name: String,
    #[serde(default)]
    pub session_number: Option<u32>,
    pub title: String,
    #[serde(default)]
    pub scene_title: String,
    #[serde(default)]
    pub participant_ids: Vec<String>,
}

#[derive(Deserialize)]
pub struct UpdateVttSessionRequest {
    pub campaign_name: Option<String>,
    pub session_number: Option<u32>,
    pub title: Option<String>,
    pub scene_title: Option<String>,
    pub status: Option<String>,
    pub participant_ids: Option<Vec<String>>,
    pub initiative_round: Option<u32>,
    pub active_turn_index: Option<usize>,
    pub combatants: Option<Vec<VttCombatant>>,
    pub clocks: Option<Vec<VttClock>>,
    pub board_mode: Option<String>,
    pub zones: Option<Vec<VttTacticalZone>>,
    pub tokens: Option<Vec<VttMapToken>>,
    pub fog_cells: Option<Vec<String>>,
}

#[derive(Deserialize)]
pub struct VttCopilotRequest {
    pub agent: String, // "director" | "arbiter"
    pub prompt: String,
    #[serde(default)]
    pub scene_context: Option<String>,
}

#[derive(Serialize)]
pub struct VttCopilotResponse {
    pub agent: String,
    pub draft: String,
    pub citations: Vec<Citation>,
    pub model_used: Option<String>,
}

#[derive(Deserialize)]
pub struct ListEventsQuery {
    #[serde(default)]
    pub role: Option<String>,
    #[serde(default)]
    pub actor_id: Option<String>,
}

#[derive(Deserialize)]
pub struct AppendVttEventRequest {
    #[serde(default = "default_scene_channel")]
    pub channel: String, // "scene" | "whisper" | "ooc"
    #[serde(default)]
    pub event_type: Option<String>,
    #[serde(default = "default_gm_actor")]
    pub actor_id: String,
    #[serde(default)]
    pub recipient_id: Option<String>,
    pub text: String,
}

#[derive(Deserialize)]
pub struct RollVttDiceRequest {
    pub mode: String, // "shadowrun" | "ars_magica" | "standard" | "expression"
    #[serde(default = "default_gm_actor")]
    pub actor_id: String,
    #[serde(default)]
    pub label: Option<String>,
    #[serde(default)]
    pub pool_size: Option<usize>,
    #[serde(default)]
    pub botch_dice: Option<usize>,
    #[serde(default)]
    pub count: Option<usize>,
    #[serde(default)]
    pub sides: Option<u32>,
    #[serde(default)]
    pub modifier: Option<i64>,
    #[serde(default)]
    pub expression: Option<String>,
    #[serde(default)]
    pub threshold: Option<i64>,
    #[serde(default)]
    pub physical_override: Option<i64>,
    #[serde(default = "default_scene_channel")]
    pub channel: String,
}

#[derive(Serialize)]
pub struct RollVttDiceResponse {
    pub entry: SessionLogEntry,
    pub roll_result: serde_json::Value,
    pub is_override: bool,
}

#[derive(Deserialize)]
pub struct RewindVttRequest {
    #[serde(default = "default_one")]
    pub turns_to_rewind: usize,
}

fn default_scene_channel() -> String {
    "scene".to_string()
}

fn default_gm_actor() -> String {
    "MJ".to_string()
}

fn default_one() -> usize {
    1
}

fn vtt_channels() -> &'static Mutex<HashMap<String, broadcast::Sender<String>>> {
    static CHANNELS: OnceLock<Mutex<HashMap<String, broadcast::Sender<String>>>> = OnceLock::new();
    CHANNELS.get_or_init(|| Mutex::new(HashMap::new()))
}

fn get_or_create_session_sender(theater_id: &str, session_id: &str) -> broadcast::Sender<String> {
    let key = format!("{}::{}", normalize_theater_dir(theater_id), session_id);
    let mut map = vtt_channels().lock().unwrap_or_else(|e| e.into_inner());
    map.entry(key)
        .or_insert_with(|| broadcast::channel::<String>(32).0)
        .clone()
}

fn notify_session_update(theater_id: &str, session_id: &str, kind: &str) {
    let sender = get_or_create_session_sender(theater_id, session_id);
    let payload = serde_json::json!({ "type": kind, "session_id": session_id }).to_string();
    let _ = sender.send(payload);
}

fn sanitize_map_filename(raw: &str) -> Option<String> {
    let base = StdPath::new(raw.trim()).file_name()?.to_str()?;
    let cleaned: String = base
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '.' || c == '-' || c == '_' {
                c
            } else {
                '_'
            }
        })
        .collect();
    if cleaned.is_empty() || cleaned.contains("..") {
        None
    } else {
        Some(cleaned)
    }
}

fn sanitize_session_id(raw: &str) -> Option<String> {
    let cleaned: String = raw
        .trim()
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
        .collect();
    if cleaned.is_empty() || cleaned.contains("..") {
        None
    } else {
        Some(cleaned)
    }
}

fn slugify_session_title(title: &str) -> String {
    let base: String = title
        .trim()
        .to_lowercase()
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() { c } else { '-' })
        .collect();
    let trimmed = base.trim_matches('-');
    let short: String = trimmed.chars().take(28).collect();
    let suffix = (chrono::Utc::now().timestamp_micros().unsigned_abs() % 0xFF_FFFF) as u32;
    if short.is_empty() {
        format!("table-{:06x}", suffix)
    } else {
        format!("{}-{:06x}", short.trim_matches('-'), suffix)
    }
}

fn session_dir(theater_path: &StdPath, session_id: &str) -> Option<PathBuf> {
    let safe = sanitize_session_id(session_id)?;
    Some(theater_path.join("05_plays").join(safe))
}

fn read_session_from_dir(dir: &StdPath) -> Option<VttSession> {
    let meta_path = dir.join("session.json");
    if !meta_path.is_file() {
        return None;
    }
    let raw = std::fs::read_to_string(&meta_path).ok()?;
    let mut sess: VttSession = serde_json::from_str(&raw).ok()?;
    if sess.id.is_empty() {
        sess.id = dir.file_name()?.to_string_lossy().to_string();
    }
    let logs = SessionEventLogger::read_all_events(&dir.join("session_logs.jsonl")).ok()?;
    sess.events_count = logs.len();
    Some(sess)
}

fn save_session_to_dir(dir: &StdPath, sess: &VttSession) -> Result<(), std::io::Error> {
    std::fs::create_dir_all(dir)?;
    let json = serde_json::to_string_pretty(sess).map_err(std::io::Error::other)?;
    std::fs::write(dir.join("session.json"), json)
}

pub fn list_vtt_sessions_in_theater(theater_path: &StdPath) -> Vec<VttSession> {
    let plays_dir = theater_path.join("05_plays");
    let Ok(entries) = std::fs::read_dir(&plays_dir) else {
        return Vec::new();
    };
    let mut out = Vec::new();
    for entry in entries.flatten() {
        if entry.path().is_dir() {
            if let Some(sess) = read_session_from_dir(&entry.path()) {
                out.push(sess);
            }
        }
    }
    out.sort_by(|a, b| {
        let a_arch = a.status == "archived";
        let b_arch = b.status == "archived";
        a_arch
            .cmp(&b_arch)
            .then_with(|| b.updated_at.cmp(&a.updated_at))
    });
    out
}

pub fn create_vtt_session_in_theater(
    theater_path: &StdPath,
    req: CreateVttSessionRequest,
) -> Result<VttSession, StatusCode> {
    let title = req.title.trim();
    if title.is_empty() {
        return Err(StatusCode::BAD_REQUEST);
    }
    let id = slugify_session_title(title);
    let now = chrono::Utc::now().to_rfc3339();
    let scene_title = if req.scene_title.trim().is_empty() {
        "Prologue".to_string()
    } else {
        req.scene_title.trim().to_string()
    };
    let sess = VttSession {
        id: id.clone(),
        campaign_name: req.campaign_name.trim().to_string(),
        session_number: req.session_number.unwrap_or(1).max(1),
        title: title.to_string(),
        scene_title,
        status: "active".to_string(),
        participant_ids: req.participant_ids,
        created_at: now.clone(),
        updated_at: now,
        events_count: 0,
        initiative_round: 1,
        active_turn_index: 0,
        combatants: Vec::new(),
        clocks: Vec::new(),
        board_mode: "journal".to_string(),
        zones: Vec::new(),
        map_image_file: None,
        tokens: Vec::new(),
        fog_cells: Vec::new(),
    };
    let dir = session_dir(theater_path, &id).ok_or(StatusCode::BAD_REQUEST)?;
    save_session_to_dir(&dir, &sess).map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    Ok(sess)
}

pub fn filter_events_for_role(
    entries: Vec<SessionLogEntry>,
    role: Option<&str>,
    actor_id: Option<&str>,
) -> Vec<SessionLogEntry> {
    let is_player = role
        .map(|r| r.eq_ignore_ascii_case("player"))
        .unwrap_or(false);
    if !is_player {
        return entries;
    }
    let viewer = actor_id.unwrap_or("").trim();
    entries
        .into_iter()
        .filter(|entry| {
            if entry.channel != "whisper" {
                return true;
            }
            if viewer.is_empty() {
                return false;
            }
            let recipient = entry
                .payload
                .get("recipient_id")
                .and_then(|v| v.as_str())
                .unwrap_or("");
            entry.actor_id.eq_ignore_ascii_case(viewer) || recipient.eq_ignore_ascii_case(viewer)
        })
        .collect()
}

pub fn execute_vtt_roll(
    theater_path: &StdPath,
    session_id: &str,
    req: RollVttDiceRequest,
) -> Result<RollVttDiceResponse, (StatusCode, String)> {
    let dir = session_dir(theater_path, session_id)
        .ok_or((StatusCode::BAD_REQUEST, "Invalid session_id".to_string()))?;
    let mut sess = read_session_from_dir(&dir)
        .ok_or((StatusCode::NOT_FOUND, "VTT session not found".to_string()))?;

    let actor = if req.actor_id.trim().is_empty() {
        "MJ".to_string()
    } else {
        req.actor_id.trim().to_string()
    };
    let label = req
        .label
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("Jet de dés");
    let channel = match req.channel.as_str() {
        "whisper" | "ooc" => req.channel.clone(),
        _ => "scene".to_string(),
    };

    let (summary, roll_result, is_override) = if let Some(forced) = req.physical_override {
        let mut s = format!("{} — Résultat physique (Override MJ) : {}", label, forced);
        if let Some(th) = req.threshold {
            let ok = forced >= th;
            s.push_str(&format!(
                " vs Seuil {} → {}",
                th,
                if ok { "Réussite" } else { "Échec" }
            ));
        }
        let val = serde_json::json!({
            "mode": req.mode,
            "label": label,
            "physical_override": forced,
            "threshold": req.threshold,
            "total": forced,
        });
        (s, val, true)
    } else {
        match req.mode.as_str() {
            "shadowrun" => {
                let pool = req.pool_size.unwrap_or(6).clamp(1, 100);
                let res = DiceEngine::roll_shadowrun(pool);
                let mut s = format!(
                    "{} ({}d6) : {} succès ({} × 1)",
                    label, res.pool_size, res.hits, res.ones
                );
                if res.is_critical_glitch {
                    s.push_str(" — COMPLICATION CRITIQUE !");
                } else if res.is_glitch {
                    s.push_str(" — Complication");
                }
                if let Some(th) = req.threshold {
                    let ok = (res.hits as i64) >= th;
                    s.push_str(&format!(
                        " [Seuil {} : {}]",
                        th,
                        if ok { "Réussite" } else { "Échec" }
                    ));
                }
                let mut val = serde_json::to_value(&res).unwrap_or_default();
                if let Some(obj) = val.as_object_mut() {
                    obj.insert("mode".to_string(), serde_json::json!("shadowrun"));
                    obj.insert("label".to_string(), serde_json::json!(label));
                    if let Some(th) = req.threshold {
                        obj.insert("threshold".to_string(), serde_json::json!(th));
                    }
                }
                (s, val, false)
            }
            "ars_magica" => {
                let botch_dice = req.botch_dice.unwrap_or(1).min(20);
                let mod_val = req.modifier.unwrap_or(0);
                let res = DiceEngine::roll_ars_magica_stress(botch_dice);
                let total = if res.is_botch {
                    0
                } else {
                    (res.final_die_value as i64) + mod_val
                };
                let s = if res.is_botch {
                    format!(
                        "{} (Dé de stress, {} dés de désastre) : DÉSASTRE ! ({} zéro(s))",
                        label, res.botch_dice, res.botch_zeros
                    )
                } else if res.multiplier > 1 {
                    format!(
                        "{} (Dé de stress ×{}) : {} + ({:+}) = {}",
                        label, res.multiplier, res.final_die_value, mod_val, total
                    )
                } else {
                    format!(
                        "{} (Dé de stress) : {} + ({:+}) = {}",
                        label, res.final_die_value, mod_val, total
                    )
                };
                let mut val = serde_json::to_value(&res).unwrap_or_default();
                if let Some(obj) = val.as_object_mut() {
                    obj.insert("mode".to_string(), serde_json::json!("ars_magica"));
                    obj.insert("label".to_string(), serde_json::json!(label));
                    obj.insert("modifier".to_string(), serde_json::json!(mod_val));
                    obj.insert("total".to_string(), serde_json::json!(total));
                }
                (s, val, false)
            }
            "expression" => {
                let expr = req
                    .expression
                    .as_deref()
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .unwrap_or("1d20");
                let res = AdvancedDiceParser::parse_and_roll(expr).map_err(|e| {
                    (
                        StatusCode::BAD_REQUEST,
                        format!("Invalid expression: {}", e),
                    )
                })?;
                let mut s = format!("{} ({}) : Total {}", label, res.expression, res.total);
                if let Some(th) = req.threshold {
                    let ok = res.total >= th;
                    s.push_str(&format!(
                        " [DD {} : {}]",
                        th,
                        if ok { "Réussite" } else { "Échec" }
                    ));
                }
                let mut val = serde_json::to_value(&res).unwrap_or_default();
                if let Some(obj) = val.as_object_mut() {
                    obj.insert("mode".to_string(), serde_json::json!("expression"));
                    obj.insert("label".to_string(), serde_json::json!(label));
                }
                (s, val, false)
            }
            _ => {
                let count = req.count.unwrap_or(1).clamp(1, 100);
                let sides = req.sides.unwrap_or(20).clamp(2, 1000);
                let modifier = req.modifier.unwrap_or(0);
                let res = DiceEngine::roll_standard(count, sides, modifier);
                let mut s = format!("{} ({}) : Total {}", label, res.expression, res.total);
                if let Some(th) = req.threshold {
                    let ok = res.total >= th;
                    s.push_str(&format!(
                        " [DD {} : {}]",
                        th,
                        if ok { "Réussite" } else { "Échec" }
                    ));
                }
                let mut val = serde_json::to_value(&res).unwrap_or_default();
                if let Some(obj) = val.as_object_mut() {
                    obj.insert("mode".to_string(), serde_json::json!("standard"));
                    obj.insert("label".to_string(), serde_json::json!(label));
                }
                (s, val, false)
            }
        }
    };

    let event_type = if is_override {
        "gm_override"
    } else {
        "mechanical_resolution"
    };
    let entry = SessionEventLogger::append_event(
        &dir.join("session_logs.jsonl"),
        event_type,
        &actor,
        &channel,
        &summary,
        roll_result.clone(),
    )
    .map_err(|_| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            "Failed to persist event".to_string(),
        )
    })?;

    sess.updated_at = chrono::Utc::now().to_rfc3339();
    sess.events_count += 1;
    let _ = save_session_to_dir(&dir, &sess);

    Ok(RollVttDiceResponse {
        entry,
        roll_result,
        is_override,
    })
}

pub async fn list_vtt_sessions_handler(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
) -> Result<Json<Vec<VttSession>>, StatusCode> {
    let theater_path = state.workspaces_root.join(normalize_theater_dir(&id));
    let _ws = TheaterWorkspace::open(&theater_path).map_err(|_| StatusCode::NOT_FOUND)?;
    Ok(Json(list_vtt_sessions_in_theater(&theater_path)))
}

pub async fn create_vtt_session_handler(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
    Json(payload): Json<CreateVttSessionRequest>,
) -> Result<Json<VttSession>, StatusCode> {
    let theater_path = state.workspaces_root.join(normalize_theater_dir(&id));
    let _ws = TheaterWorkspace::open(&theater_path).map_err(|_| StatusCode::NOT_FOUND)?;
    let sess = create_vtt_session_in_theater(&theater_path, payload)?;
    Ok(Json(sess))
}

pub async fn update_vtt_session_handler(
    State(state): State<Arc<AppState>>,
    Path((id, session_id)): Path<(String, String)>,
    Json(payload): Json<UpdateVttSessionRequest>,
) -> Result<Json<VttSession>, StatusCode> {
    let theater_path = state.workspaces_root.join(normalize_theater_dir(&id));
    let _ws = TheaterWorkspace::open(&theater_path).map_err(|_| StatusCode::NOT_FOUND)?;
    let dir = session_dir(&theater_path, &session_id).ok_or(StatusCode::BAD_REQUEST)?;
    let mut sess = read_session_from_dir(&dir).ok_or(StatusCode::NOT_FOUND)?;

    if let Some(campaign_name) = payload.campaign_name {
        sess.campaign_name = campaign_name.trim().to_string();
    }
    if let Some(session_number) = payload.session_number {
        sess.session_number = session_number.max(1);
    }
    if let Some(title) = payload.title {
        let trimmed = title.trim();
        if !trimmed.is_empty() {
            sess.title = trimmed.to_string();
        }
    }
    if let Some(scene_title) = payload.scene_title {
        sess.scene_title = scene_title.trim().to_string();
    }
    if let Some(status) = payload.status {
        if status == "active" || status == "archived" {
            sess.status = status;
        }
    }
    if let Some(pids) = payload.participant_ids {
        sess.participant_ids = pids;
    }
    if let Some(round) = payload.initiative_round {
        sess.initiative_round = round.max(1);
    }
    if let Some(idx) = payload.active_turn_index {
        sess.active_turn_index = idx;
    }
    if let Some(combatants) = payload.combatants {
        sess.combatants = combatants;
    }
    if let Some(clocks) = payload.clocks {
        sess.clocks = clocks;
    }
    if let Some(board_mode) = payload.board_mode {
        if matches!(board_mode.as_str(), "journal" | "zones" | "map") {
            sess.board_mode = board_mode;
        }
    }
    if let Some(zones) = payload.zones {
        sess.zones = zones;
    }
    if let Some(tokens) = payload.tokens {
        sess.tokens = tokens;
    }
    if let Some(fog_cells) = payload.fog_cells {
        sess.fog_cells = fog_cells;
    }
    sess.updated_at = chrono::Utc::now().to_rfc3339();
    save_session_to_dir(&dir, &sess).map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    notify_session_update(&id, &session_id, "session_updated");
    Ok(Json(sess))
}

pub async fn delete_vtt_session_handler(
    State(state): State<Arc<AppState>>,
    Path((id, session_id)): Path<(String, String)>,
) -> Result<StatusCode, StatusCode> {
    let theater_path = state.workspaces_root.join(normalize_theater_dir(&id));
    let _ws = TheaterWorkspace::open(&theater_path).map_err(|_| StatusCode::NOT_FOUND)?;
    let dir = session_dir(&theater_path, &session_id).ok_or(StatusCode::BAD_REQUEST)?;
    if !dir.exists() {
        return Err(StatusCode::NOT_FOUND);
    }
    std::fs::remove_dir_all(&dir).map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn list_vtt_session_events_handler(
    State(state): State<Arc<AppState>>,
    Path((id, session_id)): Path<(String, String)>,
    Query(query): Query<ListEventsQuery>,
) -> Result<Json<Vec<SessionLogEntry>>, StatusCode> {
    let theater_path = state.workspaces_root.join(normalize_theater_dir(&id));
    let _ws = TheaterWorkspace::open(&theater_path).map_err(|_| StatusCode::NOT_FOUND)?;
    let dir = session_dir(&theater_path, &session_id).ok_or(StatusCode::BAD_REQUEST)?;
    if !dir.join("session.json").is_file() {
        return Err(StatusCode::NOT_FOUND);
    }
    let all = SessionEventLogger::read_all_events(&dir.join("session_logs.jsonl"))
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    Ok(Json(filter_events_for_role(
        all,
        query.role.as_deref(),
        query.actor_id.as_deref(),
    )))
}

pub async fn append_vtt_session_event_handler(
    State(state): State<Arc<AppState>>,
    Path((id, session_id)): Path<(String, String)>,
    Json(payload): Json<AppendVttEventRequest>,
) -> Result<Json<SessionLogEntry>, StatusCode> {
    let theater_path = state.workspaces_root.join(normalize_theater_dir(&id));
    let _ws = TheaterWorkspace::open(&theater_path).map_err(|_| StatusCode::NOT_FOUND)?;
    let dir = session_dir(&theater_path, &session_id).ok_or(StatusCode::BAD_REQUEST)?;
    let mut sess = read_session_from_dir(&dir).ok_or(StatusCode::NOT_FOUND)?;

    let text = payload.text.trim();
    if text.is_empty() {
        return Err(StatusCode::BAD_REQUEST);
    }
    let channel = match payload.channel.as_str() {
        "whisper" | "ooc" => payload.channel,
        _ => "scene".to_string(),
    };
    let actor = if payload.actor_id.trim().is_empty() {
        "MJ".to_string()
    } else {
        payload.actor_id.trim().to_string()
    };
    let event_type = payload
        .event_type
        .as_deref()
        .filter(|s| !s.is_empty())
        .unwrap_or("channel_message");

    let entry = SessionEventLogger::append_event(
        &dir.join("session_logs.jsonl"),
        event_type,
        &actor,
        &channel,
        text,
        serde_json::json!({
            "recipient_id": payload.recipient_id,
            "channel": channel,
        }),
    )
    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    sess.updated_at = chrono::Utc::now().to_rfc3339();
    sess.events_count += 1;
    let _ = save_session_to_dir(&dir, &sess);
    notify_session_update(&id, &session_id, "event_added");
    Ok(Json(entry))
}

pub async fn roll_vtt_session_dice_handler(
    State(state): State<Arc<AppState>>,
    Path((id, session_id)): Path<(String, String)>,
    Json(payload): Json<RollVttDiceRequest>,
) -> Result<Json<RollVttDiceResponse>, (StatusCode, String)> {
    let theater_path = state.workspaces_root.join(normalize_theater_dir(&id));
    let _ws = TheaterWorkspace::open(&theater_path)
        .map_err(|_| (StatusCode::NOT_FOUND, "Theater not found".to_string()))?;
    let res = execute_vtt_roll(&theater_path, &session_id, payload)?;
    notify_session_update(&id, &session_id, "event_added");
    Ok(Json(res))
}

pub async fn rewind_vtt_session_handler(
    State(state): State<Arc<AppState>>,
    Path((id, session_id)): Path<(String, String)>,
    Json(payload): Json<RewindVttRequest>,
) -> Result<Json<Vec<SessionLogEntry>>, StatusCode> {
    let theater_path = state.workspaces_root.join(normalize_theater_dir(&id));
    let _ws = TheaterWorkspace::open(&theater_path).map_err(|_| StatusCode::NOT_FOUND)?;
    let dir = session_dir(&theater_path, &session_id).ok_or(StatusCode::BAD_REQUEST)?;
    let mut sess = read_session_from_dir(&dir).ok_or(StatusCode::NOT_FOUND)?;

    let remaining = SessionEventLogger::rewind_events(
        &dir.join("session_logs.jsonl"),
        payload.turns_to_rewind.max(1),
    )
    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    sess.updated_at = chrono::Utc::now().to_rfc3339();
    sess.events_count = remaining.len();
    let _ = save_session_to_dir(&dir, &sess);
    notify_session_update(&id, &session_id, "event_added");
    Ok(Json(remaining))
}

pub async fn upload_vtt_map_handler(
    State(state): State<Arc<AppState>>,
    Path((id, session_id)): Path<(String, String)>,
    Json(payload): Json<UploadVttMapRequest>,
) -> Result<Json<VttSession>, (StatusCode, String)> {
    let theater_path = state.workspaces_root.join(normalize_theater_dir(&id));
    let _ws = TheaterWorkspace::open(&theater_path)
        .map_err(|_| (StatusCode::NOT_FOUND, "Theater not found".to_string()))?;
    let dir = session_dir(&theater_path, &session_id)
        .ok_or((StatusCode::BAD_REQUEST, "Invalid session_id".to_string()))?;
    let mut sess = read_session_from_dir(&dir)
        .ok_or((StatusCode::NOT_FOUND, "VTT session not found".to_string()))?;

    let safe_name = sanitize_map_filename(&payload.file_name)
        .ok_or((StatusCode::BAD_REQUEST, "Invalid filename".to_string()))?;
    let stored_name = format!("map_{}", safe_name);
    let raw_b64 = payload
        .data_base64
        .split_once(",")
        .map(|(_, b)| b)
        .unwrap_or(&payload.data_base64);
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(raw_b64.trim())
        .map_err(|e| (StatusCode::BAD_REQUEST, format!("Base64 invalide: {}", e)))?;

    std::fs::write(dir.join(&stored_name), bytes)
        .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;
    sess.map_image_file = Some(stored_name);
    sess.board_mode = "map".to_string();
    sess.updated_at = chrono::Utc::now().to_rfc3339();
    save_session_to_dir(&dir, &sess)
        .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;
    notify_session_update(&id, &session_id, "session_updated");
    Ok(Json(sess))
}

pub async fn get_vtt_map_handler(
    State(state): State<Arc<AppState>>,
    Path((id, session_id, file_name)): Path<(String, String, String)>,
) -> impl IntoResponse {
    let theater_path = state.workspaces_root.join(normalize_theater_dir(&id));
    let Some(dir) = session_dir(&theater_path, &session_id) else {
        return StatusCode::BAD_REQUEST.into_response();
    };
    let Some(safe_name) = sanitize_map_filename(&file_name) else {
        return StatusCode::BAD_REQUEST.into_response();
    };
    let file_path = dir.join(&safe_name);
    if !file_path.is_file() {
        return StatusCode::NOT_FOUND.into_response();
    }
    let Ok(bytes) = std::fs::read(&file_path) else {
        return StatusCode::INTERNAL_SERVER_ERROR.into_response();
    };
    let mime = mime_guess::from_path(&safe_name).first_or_octet_stream();
    ([(header::CONTENT_TYPE, mime.as_ref().to_string())], bytes).into_response()
}

pub async fn vtt_session_stream_handler(
    Path((id, session_id)): Path<(String, String)>,
) -> Sse<impl tokio_stream::Stream<Item = Result<Event, std::convert::Infallible>>> {
    let mut rx = get_or_create_session_sender(&id, &session_id).subscribe();
    let (tx, out_rx) = tokio::sync::mpsc::channel::<Result<Event, std::convert::Infallible>>(32);

    tokio::spawn(async move {
        let ready =
            serde_json::json!({ "type": "connected", "session_id": session_id }).to_string();
        if tx
            .send(Ok(Event::default().event("vtt_sync").data(ready)))
            .await
            .is_err()
        {
            return;
        }
        loop {
            match rx.recv().await {
                Ok(msg) => {
                    if tx
                        .send(Ok(Event::default().event("vtt_sync").data(msg)))
                        .await
                        .is_err()
                    {
                        break;
                    }
                }
                Err(broadcast::error::RecvError::Lagged(_)) => continue,
                Err(broadcast::error::RecvError::Closed) => break,
            }
        }
    });

    let stream = tokio_stream::wrappers::ReceiverStream::new(out_rx);
    Sse::new(stream).keep_alive(KeepAlive::default())
}

pub async fn vtt_copilot_handler(
    State(state): State<Arc<AppState>>,
    Path((id, session_id)): Path<(String, String)>,
    Json(payload): Json<VttCopilotRequest>,
) -> Result<Json<VttCopilotResponse>, (StatusCode, String)> {
    let theater_path = state.workspaces_root.join(normalize_theater_dir(&id));
    let ws = TheaterWorkspace::open(&theater_path)
        .map_err(|_| (StatusCode::NOT_FOUND, "Theater not found".to_string()))?;
    let dir = session_dir(&theater_path, &session_id)
        .ok_or((StatusCode::BAD_REQUEST, "Invalid session_id".to_string()))?;
    let sess = read_session_from_dir(&dir)
        .ok_or((StatusCode::NOT_FOUND, "VTT session not found".to_string()))?;

    let prompt_trimmed = payload.prompt.trim();
    if prompt_trimmed.is_empty() {
        return Err((
            StatusCode::BAD_REQUEST,
            "Prompt cannot be empty".to_string(),
        ));
    }

    let recent =
        SessionEventLogger::read_all_events(&dir.join("session_logs.jsonl")).unwrap_or_default();
    let tail_summary: Vec<String> = recent
        .iter()
        .rev()
        .take(6)
        .collect::<Vec<_>>()
        .into_iter()
        .rev()
        .map(|e| format!("- [{}] {} : {}", e.channel, e.actor_id, e.summary))
        .collect();

    let agent = if payload.agent == "arbiter" {
        "arbiter".to_string()
    } else {
        "director".to_string()
    };

    let extra_ctx = payload
        .scene_context
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("Aucun contexte additionnel.");

    let orchestrator_query = if agent == "arbiter" {
        format!(
            "[COPILOTE LÉGISTE — TABLE VIRTUELLE | Système: {} | Table: {} | Scène: {}]\n\
            Arbitre brièvement en français la question de règles ci-dessous en t'appuyant sur les sources officielles et règles maison du théâtre. \
            Ne lance aucun dé (les dés sont gérés par dramatis-machina).\n\
            Contexte récent:\n{}\n{}\n\nQuestion d'arbitrage : {}",
            ws.manifest.system_id,
            sess.title,
            sess.scene_title,
            if tail_summary.is_empty() { "(aucun événement)".to_string() } else { tail_summary.join("\n") },
            extra_ctx,
            prompt_trimmed
        )
    } else {
        format!(
            "[COPILOTE METTEUR EN SCÈNE — TABLE VIRTUELLE | Univers: {} | Scène: {}]\n\
            Rédige en français une proposition courte et évocatrice (description sensorielle ou réaction PNJ, 1 à 2 paragraphes max) prête à être relue et publiée par le MJ. \
            Ne calcule ni ne lance aucun dé.\n\
            Événements récents:\n{}\n{}\n\nDemande du MJ : {}",
            ws.manifest.name,
            sess.scene_title,
            if tail_summary.is_empty() { "(début de scène)".to_string() } else { tail_summary.join("\n") },
            extra_ctx,
            prompt_trimmed
        )
    };

    let req = WorkflowRequest {
        theater_id: id,
        theater_root: theater_path,
        workflow_id: "WF-01".to_string(),
        input: serde_json::json!({
            "query": orchestrator_query,
            "reasoning_mode": "fast",
            "deep_mode": false,
            "required_tags": if agent == "arbiter" {
                Some(vec!["rules".to_string(), "house_rules".to_string(), "grimoire_gear".to_string()])
            } else {
                None::<Vec<String>>
            }
        }),
        dry_run: true,
        role: Role::Gm,
        runtime_override: None,
    };

    let exec = OrchestratorEngine::execute(req)
        .await
        .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;

    let verdict: ArchivistVerdict = serde_json::from_value(exec.output)
        .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;

    Ok(Json(VttCopilotResponse {
        agent,
        draft: verdict.answer,
        citations: verdict.citations,
        model_used: verdict.model_used,
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_vtt_session_crud_rolls_whisper_filter_and_rewind() {
        let base_tmp = std::env::temp_dir().join(format!(
            "dramatis_vtt_test_{}",
            chrono::Utc::now().timestamp_nanos_opt().unwrap_or(1)
        ));
        let theater_root = base_tmp.join("ShadowrunTest.dramatis");
        std::fs::create_dir_all(theater_root.join("05_plays")).unwrap();

        let created = create_vtt_session_in_theater(
            &theater_root,
            CreateVttSessionRequest {
                campaign_name: "Ombres de Seattle".to_string(),
                session_number: Some(2),
                title: "Infiltration Renraku".to_string(),
                scene_title: "Toits du secteur 4".to_string(),
                participant_ids: vec!["technomancien".to_string(), "m_johnson".to_string()],
            },
        )
        .unwrap();
        assert_eq!(created.campaign_name, "Ombres de Seattle");
        assert_eq!(created.session_number, 2);
        assert_eq!(created.title, "Infiltration Renraku");
        assert_eq!(list_vtt_sessions_in_theater(&theater_root).len(), 1);

        // Deterministic Shadowrun roll
        let sr_roll = execute_vtt_roll(
            &theater_root,
            &created.id,
            RollVttDiceRequest {
                mode: "shadowrun".to_string(),
                actor_id: "Technomancien".to_string(),
                label: Some("Piratage Matrice".to_string()),
                pool_size: Some(10),
                botch_dice: None,
                count: None,
                sides: None,
                modifier: None,
                expression: None,
                threshold: Some(3),
                physical_override: None,
                channel: "scene".to_string(),
            },
        )
        .unwrap();
        assert!(!sr_roll.is_override);
        assert_eq!(sr_roll.entry.event_type, "mechanical_resolution");

        // Physical GM override roll
        let gm_override = execute_vtt_roll(
            &theater_root,
            &created.id,
            RollVttDiceRequest {
                mode: "shadowrun".to_string(),
                actor_id: "Flingueur".to_string(),
                label: Some("Tir d'opportunité".to_string()),
                pool_size: Some(8),
                botch_dice: None,
                count: None,
                sides: None,
                modifier: None,
                expression: None,
                threshold: Some(4),
                physical_override: Some(5),
                channel: "scene".to_string(),
            },
        )
        .unwrap();
        assert!(gm_override.is_override);
        assert_eq!(gm_override.entry.event_type, "gm_override");
        assert!(gm_override.entry.summary.contains("Réussite"));

        // Append a private whisper for Technomancien
        let sdir = session_dir(&theater_root, &created.id).unwrap();
        SessionEventLogger::append_event(
            &sdir.join("session_logs.jsonl"),
            "channel_message",
            "MJ",
            "whisper",
            "Tu repères une porte dérobée matricielle.",
            serde_json::json!({ "recipient_id": "Technomancien" }),
        )
        .unwrap();

        let all_events =
            SessionEventLogger::read_all_events(&sdir.join("session_logs.jsonl")).unwrap();
        assert_eq!(all_events.len(), 3);

        // Fog of war: Flingueur must NOT see Technomancien's whisper
        let flingueur_view =
            filter_events_for_role(all_events.clone(), Some("player"), Some("Flingueur"));
        assert_eq!(flingueur_view.len(), 2);
        let tech_view = filter_events_for_role(all_events, Some("player"), Some("Technomancien"));
        assert_eq!(tech_view.len(), 3);

        // Rewind last event
        let after_rewind =
            SessionEventLogger::rewind_events(&sdir.join("session_logs.jsonl"), 1).unwrap();
        assert_eq!(after_rewind.len(), 2);

        // Combatants, initiative round & tension clocks round-trip persistence
        let mut reloaded = read_session_from_dir(&sdir).unwrap();
        reloaded.initiative_round = 3;
        reloaded.active_turn_index = 1;
        reloaded.combatants = vec![VttCombatant {
            id: "tech1".to_string(),
            name: "Technomancien".to_string(),
            kind: "pc".to_string(),
            initiative: 14,
            physical_damage: 2,
            physical_max: 10,
            stun_damage: 1,
            stun_max: 10,
            edge_or_bonus: 2,
            conditions: vec!["À couvert".to_string()],
        }];
        reloaded.clocks = vec![VttClock {
            id: "clk1".to_string(),
            title: "Alerte Sécurité".to_string(),
            segments: 6,
            filled: 3,
            color: "coral".to_string(),
        }];
        reloaded.zones = vec![VttTacticalZone {
            id: "z1".to_string(),
            title: "Entrepôt Renraku".to_string(),
            description: "Quai de chargement brumeux".to_string(),
            tags: vec!["Couvert +2".to_string()],
            occupant_ids: vec!["tech1".to_string()],
        }];
        reloaded.tokens = vec![VttMapToken {
            id: "tech1".to_string(),
            name: "Technomancien".to_string(),
            kind: "pc".to_string(),
            x: 32.5,
            y: 64.0,
            color: "#10b981".to_string(),
        }];
        reloaded.fog_cells = vec!["0,0".to_string(), "1,2".to_string()];
        reloaded.board_mode = "map".to_string();
        save_session_to_dir(&sdir, &reloaded).unwrap();

        let verified = read_session_from_dir(&sdir).unwrap();
        assert_eq!(verified.initiative_round, 3);
        assert_eq!(verified.active_turn_index, 1);
        assert_eq!(verified.combatants.len(), 1);
        assert_eq!(verified.combatants[0].physical_damage, 2);
        assert_eq!(verified.clocks.len(), 1);
        assert_eq!(verified.clocks[0].filled, 3);
        assert_eq!(verified.zones.len(), 1);
        assert_eq!(verified.tokens.len(), 1);
        assert_eq!(verified.fog_cells, vec!["0,0", "1,2"]);
        assert_eq!(verified.board_mode, "map");

        let _ = std::fs::remove_dir_all(&base_tmp);
    }
}
