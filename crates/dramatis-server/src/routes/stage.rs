use axum::{
    extract::{Path, State},
    http::StatusCode,
    Json,
};
use dramatis_machina::{AdvancedDiceParser, DiceEngine};
use dramatis_stage::{
    ChannelType, DeterministicInterceptionEngine, InterceptionHook, InterceptionVerdict,
    MechanicalIntention, MechanicalResolution, SceneTopology, SessionEventLogger, SessionLogEntry,
    StageChannelRouter, StageResolutionGate, TacticalTag, TacticalZone, ZoneId,
};
use serde::{Deserialize, Serialize};
use std::sync::Arc;

use crate::{normalize_theater_dir, AppState};

#[derive(Deserialize)]
pub struct FilterMessageRequest {
    pub channel: ChannelType,
    pub recipient_id: String,
    pub is_gm: bool,
}

#[derive(Serialize)]
pub struct FilterMessageResponse {
    pub allowed: bool,
}

#[derive(Deserialize)]
pub struct StageResolveIntentionRequest {
    pub intention: MechanicalIntention,
    pub target_defense: i64,
    pub physical_dice_override: Option<i64>,
}

#[derive(Deserialize)]
pub struct EvaluateInterceptionRequest {
    pub hook: InterceptionHook,
    pub message_content: String,
}

#[derive(Deserialize)]
pub struct RewindStageRequest {
    pub turns_to_rewind: usize,
}

pub async fn get_default_scene_topology_handler() -> Json<SceneTopology> {
    let mut topo = SceneTopology::default();
    topo.add_zone(TacticalZone {
        id: ZoneId("zone_hall".to_string()),
        title: "Grand Hall de l'Alliance".to_string(),
        description: "Vaste salle bordée de tapisseries et de colonnes de marbre.".to_string(),
        connected_zones: vec![
            ZoneId("zone_lab".to_string()),
            ZoneId("zone_library".to_string()),
        ],
        tags: vec![TacticalTag {
            name: "Aura Hermétique 5".to_string(),
            modifier_type: "aura".to_string(),
            value: 5,
        }],
    });

    topo.add_zone(TacticalZone {
        id: ZoneId("zone_lab".to_string()),
        title: "Laboratoire Hermétique".to_string(),
        description: "Laboratoire encombré d'alambics et de fourneaux.".to_string(),
        connected_zones: vec![ZoneId("zone_hall".to_string())],
        tags: vec![TacticalTag {
            name: "Qualité +3".to_string(),
            modifier_type: "lab_quality".to_string(),
            value: 3,
        }],
    });

    topo.add_zone(TacticalZone {
        id: ZoneId("zone_library".to_string()),
        title: "Bibliothèque Hermétique".to_string(),
        description: "Rayonnages contenant les précieux Summae et Tractatus.".to_string(),
        connected_zones: vec![ZoneId("zone_hall".to_string())],
        tags: vec![TacticalTag {
            name: "Silence Sacré".to_string(),
            modifier_type: "noise_filter".to_string(),
            value: 2,
        }],
    });

    Json(topo)
}

pub async fn filter_stage_message_handler(
    Json(payload): Json<FilterMessageRequest>,
) -> Json<FilterMessageResponse> {
    let allowed = StageChannelRouter::is_recipient_allowed(
        &payload.channel,
        &payload.recipient_id,
        payload.is_gm,
    );
    Json(FilterMessageResponse { allowed })
}

pub async fn evaluate_interception_handler(
    Json(payload): Json<EvaluateInterceptionRequest>,
) -> Json<InterceptionVerdict> {
    Json(DeterministicInterceptionEngine::evaluate_interception(
        &payload.hook,
        &payload.message_content,
    ))
}

pub async fn stage_resolve_intention_handler(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
    Json(payload): Json<StageResolveIntentionRequest>,
) -> Result<Json<MechanicalResolution>, StatusCode> {
    let roll_total = if let Some(forced) = payload.physical_dice_override {
        forced
    } else if let Ok(parsed) =
        AdvancedDiceParser::parse_and_roll(&payload.intention.skill_expression)
    {
        parsed.total
    } else {
        DiceEngine::roll_standard(1, 10, 0).total
    };

    let resolution = StageResolutionGate::resolve_intention(
        payload.intention,
        roll_total,
        payload.target_defense,
    );

    // Log in session_logs.jsonl (STG-06)
    let log_path = state
        .workspaces_root
        .join(normalize_theater_dir(&id))
        .join("05_plays/default/session_logs.jsonl");
    let _ = SessionEventLogger::append_event(
        &log_path,
        "mechanical_resolution",
        &resolution.intention.actor_id,
        "#zone-main",
        &resolution.deterministic_verdict,
        serde_json::to_value(&resolution).unwrap_or_default(),
    );

    Ok(Json(resolution))
}

pub async fn list_session_logs_handler(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
) -> Result<Json<Vec<SessionLogEntry>>, StatusCode> {
    let log_path = state
        .workspaces_root
        .join(normalize_theater_dir(&id))
        .join("05_plays/default/session_logs.jsonl");
    let logs = SessionEventLogger::read_all_events(&log_path)
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    Ok(Json(logs))
}

pub async fn rewind_stage_handler(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
    Json(payload): Json<RewindStageRequest>,
) -> Result<Json<Vec<SessionLogEntry>>, StatusCode> {
    let log_path = state
        .workspaces_root
        .join(normalize_theater_dir(&id))
        .join("05_plays/default/session_logs.jsonl");
    let remaining = SessionEventLogger::rewind_events(&log_path, payload.turns_to_rewind)
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    Ok(Json(remaining))
}
