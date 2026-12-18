use axum::{
    extract::{Path, Query, State},
    http::StatusCode,
    Json,
};
use dramatis_core::theater::TheaterWorkspace;
use dramatis_machina::{AdvancedDiceParser, DiceEngine};
use dramatis_stage::{SessionEventLogger, SessionLogEntry};
use serde::{Deserialize, Serialize};
use std::path::{Path as StdPath, PathBuf};
use std::sync::Arc;

use crate::{normalize_theater_dir, AppState};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct VttSession {
    pub id: String,
    pub title: String,
    pub scene_title: String,
    pub status: String, // "active" | "archived"
    pub participant_ids: Vec<String>,
    pub created_at: String,
    pub updated_at: String,
    pub events_count: usize,
}

impl Default for VttSession {
    fn default() -> Self {
        Self {
            id: String::new(),
            title: String::new(),
            scene_title: String::new(),
            status: "active".to_string(),
            participant_ids: Vec::new(),
            created_at: String::new(),
            updated_at: String::new(),
            events_count: 0,
        }
    }
}

#[derive(Deserialize)]
pub struct CreateVttSessionRequest {
    pub title: String,
    #[serde(default)]
    pub scene_title: String,
    #[serde(default)]
    pub participant_ids: Vec<String>,
}

#[derive(Deserialize)]
pub struct UpdateVttSessionRequest {
    pub title: Option<String>,
    pub scene_title: Option<String>,
    pub status: Option<String>,
    pub participant_ids: Option<Vec<String>>,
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
        title: title.to_string(),
        scene_title,
        status: "active".to_string(),
        participant_ids: req.participant_ids,
        created_at: now.clone(),
        updated_at: now,
        events_count: 0,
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
    sess.updated_at = chrono::Utc::now().to_rfc3339();
    save_session_to_dir(&dir, &sess).map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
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
    Ok(Json(remaining))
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
                title: "Infiltration Renraku".to_string(),
                scene_title: "Toits du secteur 4".to_string(),
                participant_ids: vec!["technomancien".to_string(), "m_johnson".to_string()],
            },
        )
        .unwrap();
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

        let _ = std::fs::remove_dir_all(&base_tmp);
    }
}
