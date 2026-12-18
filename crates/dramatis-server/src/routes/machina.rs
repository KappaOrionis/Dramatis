use axum::{
    extract::{Path, State},
    http::StatusCode,
    Json,
};
use dramatis_machina::{
    AdvancedDiceParser, AdvancedRollResult, ArsMagicaStressResult, DiceEngine, DiceRollResult,
    EdgeEvaluationInput, EdgeEvaluationResult, MonteCarloSimulator, MonteCarloSummary, RhaiSandbox,
    ShadowrunPoolResult, TacticalEdgeEngine,
};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::Arc;

use crate::{normalize_theater_dir, AppState};

#[derive(Deserialize)]
pub struct RollStandardRequest {
    pub count: usize,
    pub sides: u32,
    pub modifier: i64,
}

#[derive(Deserialize)]
pub struct RollShadowrunRequest {
    pub pool_size: usize,
}

#[derive(Deserialize)]
pub struct RollArsMagicaRequest {
    pub botch_dice: usize,
}

#[derive(Deserialize)]
pub struct RollExpressionRequest {
    pub expression: String,
}

#[derive(Deserialize)]
pub struct SimulateStandardRequest {
    pub count: usize,
    pub sides: u32,
    pub modifier: i64,
    pub threshold: i64,
    pub iterations: Option<usize>,
}

#[derive(Deserialize)]
pub struct SimulateShadowrunRequest {
    pub pool_size: usize,
    pub threshold_hits: usize,
    pub iterations: Option<usize>,
}

#[derive(Deserialize)]
pub struct EvaluateRhaiRequest {
    pub script: String,
    #[serde(default)]
    pub variables: HashMap<String, i64>,
}

#[derive(Serialize)]
pub struct EvaluateRhaiResponse {
    pub result: i64,
    pub script: String,
}

pub async fn roll_standard_handler(
    Json(payload): Json<RollStandardRequest>,
) -> Json<DiceRollResult> {
    Json(DiceEngine::roll_standard(
        payload.count,
        payload.sides,
        payload.modifier,
    ))
}

pub async fn roll_shadowrun_handler(
    Json(payload): Json<RollShadowrunRequest>,
) -> Json<ShadowrunPoolResult> {
    Json(DiceEngine::roll_shadowrun(payload.pool_size))
}

pub async fn roll_ars_magica_handler(
    Json(payload): Json<RollArsMagicaRequest>,
) -> Json<ArsMagicaStressResult> {
    Json(DiceEngine::roll_ars_magica_stress(payload.botch_dice))
}

pub async fn roll_expression_handler(
    Json(payload): Json<RollExpressionRequest>,
) -> Result<Json<AdvancedRollResult>, StatusCode> {
    let res = AdvancedDiceParser::parse_and_roll(&payload.expression)
        .map_err(|_| StatusCode::BAD_REQUEST)?;
    Ok(Json(res))
}

pub async fn simulate_standard_handler(
    Json(payload): Json<SimulateStandardRequest>,
) -> Json<MonteCarloSummary> {
    let iters = payload.iterations.unwrap_or(10_000);
    Json(MonteCarloSimulator::simulate_standard_vs_threshold(
        payload.count,
        payload.sides,
        payload.modifier,
        payload.threshold,
        iters,
    ))
}

pub async fn simulate_shadowrun_handler(
    Json(payload): Json<SimulateShadowrunRequest>,
) -> Json<MonteCarloSummary> {
    let iters = payload.iterations.unwrap_or(10_000);
    Json(MonteCarloSimulator::simulate_shadowrun_hits(
        payload.pool_size,
        payload.threshold_hits,
        iters,
    ))
}

pub async fn evaluate_tactical_edge_handler(
    Json(payload): Json<EdgeEvaluationInput>,
) -> Json<EdgeEvaluationResult> {
    Json(TacticalEdgeEngine::evaluate_edge(&payload))
}

pub async fn evaluate_rhai_handler(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
    Json(payload): Json<EvaluateRhaiRequest>,
) -> Result<Json<EvaluateRhaiResponse>, StatusCode> {
    let theater_path = state.workspaces_root.join(normalize_theater_dir(&id));
    let tables_db = theater_path.join("02_machina/tables.sqlite");
    let sandbox = RhaiSandbox::with_sqlite_tables(tables_db);
    let mut scope = rhai::Scope::new();
    for (k, v) in payload.variables {
        scope.push(k, v);
    }
    let result: i64 = sandbox
        .evaluate_formula(&payload.script, scope)
        .map_err(|_| StatusCode::BAD_REQUEST)?;
    Ok(Json(EvaluateRhaiResponse {
        result,
        script: payload.script,
    }))
}
