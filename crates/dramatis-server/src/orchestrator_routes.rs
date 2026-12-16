use axum::{
    extract::{Path, Query, State},
    http::StatusCode,
    routing::{get, post},
    Json, Router,
};
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::sync::Arc;

use dramatis_core::{Role, TheaterManifest, TheaterWorkspace};
use dramatis_gateway::SouffleurClient;
use dramatis_orchestrator::{
    AgentConfig, AgentId, ConfigRegistry, DeploymentPreset, EvalRunReport, EvalRunner,
    EvalSuiteSummary, ExecutionTrace, GlobalProvidersConfig, HitlApprovalRecord, HitlDecision,
    OrchestratorEngine, PresetsCatalog, ResolvedAgentInfo, ResolvedWorkflowInfo, TraceStore,
    TraceSummary, WorkflowConfig, WorkflowExecutionResult, WorkflowRequest,
};

use crate::{normalize_theater_dir, AppState};

#[derive(Deserialize)]
pub struct ImportYamlRequest {
    pub yaml: String,
}

#[derive(Deserialize)]
pub struct RunWorkflowPayload {
    #[serde(default)]
    pub input: serde_json::Value,
    #[serde(default = "default_true")]
    pub dry_run: bool,
    #[serde(default = "default_gm_role")]
    pub role: Role,
    #[serde(default)]
    pub runtime_override: Option<serde_json::Value>,
}

fn default_true() -> bool {
    true
}

fn default_gm_role() -> Role {
    Role::Gm
}

#[derive(Deserialize)]
pub struct DecideApprovalPayload {
    pub decision: HitlDecision,
    #[serde(default)]
    pub override_payload: Option<serde_json::Value>,
    #[serde(default)]
    pub gm_note: Option<String>,
}

#[derive(Deserialize)]
pub struct RunEvalPayload {
    #[serde(default = "default_suite_id")]
    pub suite_id: String,
}

fn default_suite_id() -> String {
    "default_canonical".to_string()
}

#[derive(Deserialize)]
pub struct LimitQuery {
    pub limit: Option<usize>,
}

fn resolve_theater_root(state: &AppState, id: &str) -> (PathBuf, Option<TheaterManifest>) {
    let theater_path = state.workspaces_root.join(normalize_theater_dir(id));
    let manifest = TheaterWorkspace::open(&theater_path)
        .ok()
        .map(|ws| ws.manifest);
    (theater_path, manifest)
}

pub fn router() -> Router<Arc<AppState>> {
    Router::new()
        .route(
            "/api/orchestrator/providers",
            get(get_global_providers_handler).put(update_global_providers_handler),
        )
        .route(
            "/api/orchestrator/providers/test",
            post(test_provider_handler),
        )
        .route("/api/orchestrator/presets", get(list_presets_handler))
        .route(
            "/api/orchestrator/presets/{preset_id}",
            axum::routing::put(save_preset_handler).delete(delete_preset_handler),
        )
        .route(
            "/api/orchestrator/presets/{preset_id}/reset",
            post(reset_preset_handler),
        )
        .route(
            "/api/theaters/{id}/orchestrator/presets/{preset_id}/apply",
            post(apply_preset_handler),
        )
        .route(
            "/api/theaters/{id}/orchestrator/agents",
            get(list_agents_handler),
        )
        .route(
            "/api/theaters/{id}/orchestrator/agents/{agent_id}",
            get(get_agent_handler).put(update_agent_handler),
        )
        .route(
            "/api/theaters/{id}/orchestrator/agents/{agent_id}/reset",
            post(reset_agent_handler),
        )
        .route(
            "/api/theaters/{id}/orchestrator/agents/{agent_id}/import-yaml",
            post(import_agent_yaml_handler),
        )
        .route(
            "/api/theaters/{id}/orchestrator/workflows",
            get(list_workflows_handler),
        )
        .route(
            "/api/theaters/{id}/orchestrator/workflows/{workflow_id}",
            axum::routing::put(update_workflow_handler),
        )
        .route(
            "/api/theaters/{id}/orchestrator/workflows/{workflow_id}/reset",
            post(reset_workflow_handler),
        )
        .route(
            "/api/theaters/{id}/orchestrator/workflows/{workflow_id}/run",
            post(run_workflow_handler),
        )
        .route(
            "/api/theaters/{id}/orchestrator/traces",
            get(list_traces_handler),
        )
        .route(
            "/api/theaters/{id}/orchestrator/traces/{trace_id}",
            get(get_trace_handler),
        )
        .route(
            "/api/theaters/{id}/orchestrator/approvals",
            get(list_approvals_handler),
        )
        .route(
            "/api/theaters/{id}/orchestrator/approvals/{approval_id}/decide",
            post(decide_approval_handler),
        )
        .route(
            "/api/theaters/{id}/orchestrator/evals",
            get(list_evals_handler),
        )
        .route(
            "/api/theaters/{id}/orchestrator/evals/run",
            post(run_eval_handler),
        )
}

async fn list_agents_handler(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
) -> Result<Json<Vec<ResolvedAgentInfo>>, StatusCode> {
    let (theater_root, manifest) = resolve_theater_root(&state, &id);
    ConfigRegistry::list_agents(&theater_root, manifest.as_ref())
        .map(Json)
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)
}

async fn get_agent_handler(
    State(state): State<Arc<AppState>>,
    Path((id, agent_id)): Path<(String, String)>,
) -> Result<Json<ResolvedAgentInfo>, StatusCode> {
    let agent = AgentId::parse(&agent_id).map_err(|_| StatusCode::NOT_FOUND)?;
    let (theater_root, manifest) = resolve_theater_root(&state, &id);
    ConfigRegistry::resolve_agent(&theater_root, manifest.as_ref(), agent, None)
        .map(Json)
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)
}

async fn update_agent_handler(
    State(state): State<Arc<AppState>>,
    Path((id, agent_id)): Path<(String, String)>,
    Json(config): Json<AgentConfig>,
) -> Result<Json<ResolvedAgentInfo>, StatusCode> {
    let agent = AgentId::parse(&agent_id).map_err(|_| StatusCode::NOT_FOUND)?;
    let (theater_root, _) = resolve_theater_root(&state, &id);
    ConfigRegistry::save_agent_config(&theater_root, agent, config)
        .map(Json)
        .map_err(|_| StatusCode::BAD_REQUEST)
}

async fn reset_agent_handler(
    State(state): State<Arc<AppState>>,
    Path((id, agent_id)): Path<(String, String)>,
) -> Result<Json<ResolvedAgentInfo>, StatusCode> {
    let agent = AgentId::parse(&agent_id).map_err(|_| StatusCode::NOT_FOUND)?;
    let (theater_root, manifest) = resolve_theater_root(&state, &id);
    ConfigRegistry::reset_agent_config(&theater_root, manifest.as_ref(), agent)
        .map(Json)
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)
}

async fn import_agent_yaml_handler(
    State(state): State<Arc<AppState>>,
    Path((id, agent_id)): Path<(String, String)>,
    Json(payload): Json<ImportYamlRequest>,
) -> Result<Json<ResolvedAgentInfo>, StatusCode> {
    let agent = AgentId::parse(&agent_id).map_err(|_| StatusCode::NOT_FOUND)?;
    let (theater_root, _) = resolve_theater_root(&state, &id);
    ConfigRegistry::import_agent_yaml(&theater_root, agent, &payload.yaml)
        .map(Json)
        .map_err(|_| StatusCode::BAD_REQUEST)
}

async fn list_workflows_handler(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
) -> Result<Json<Vec<ResolvedWorkflowInfo>>, StatusCode> {
    let (theater_root, _) = resolve_theater_root(&state, &id);
    ConfigRegistry::list_workflows(&theater_root)
        .map(Json)
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)
}

async fn update_workflow_handler(
    State(state): State<Arc<AppState>>,
    Path((id, workflow_id)): Path<(String, String)>,
    Json(config): Json<WorkflowConfig>,
) -> Result<Json<ResolvedWorkflowInfo>, StatusCode> {
    let agent = AgentId::parse_workflow(&workflow_id).map_err(|_| StatusCode::NOT_FOUND)?;
    let (theater_root, _) = resolve_theater_root(&state, &id);
    ConfigRegistry::save_workflow_config(&theater_root, agent, config)
        .map(Json)
        .map_err(|_| StatusCode::BAD_REQUEST)
}

async fn reset_workflow_handler(
    State(state): State<Arc<AppState>>,
    Path((id, workflow_id)): Path<(String, String)>,
) -> Result<Json<ResolvedWorkflowInfo>, StatusCode> {
    let agent = AgentId::parse_workflow(&workflow_id).map_err(|_| StatusCode::NOT_FOUND)?;
    let (theater_root, _) = resolve_theater_root(&state, &id);
    ConfigRegistry::reset_workflow_config(&theater_root, agent)
        .map(Json)
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)
}

async fn run_workflow_handler(
    State(state): State<Arc<AppState>>,
    Path((id, workflow_id)): Path<(String, String)>,
    Json(payload): Json<RunWorkflowPayload>,
) -> Result<Json<WorkflowExecutionResult>, (StatusCode, String)> {
    let theater_root = state.workspaces_root.join(normalize_theater_dir(&id));
    let req = WorkflowRequest {
        theater_id: id,
        theater_root,
        workflow_id,
        input: payload.input,
        dry_run: payload.dry_run,
        role: payload.role,
        runtime_override: payload.runtime_override,
    };

    OrchestratorEngine::execute(req)
        .await
        .map(Json)
        .map_err(|e| (StatusCode::BAD_REQUEST, e.to_string()))
}

async fn list_traces_handler(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
    Query(q): Query<LimitQuery>,
) -> Result<Json<Vec<TraceSummary>>, StatusCode> {
    let theater_root = state.workspaces_root.join(normalize_theater_dir(&id));
    let store = TraceStore::open(&theater_root).map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    store
        .list_traces(q.limit.unwrap_or(50))
        .map(Json)
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)
}

async fn get_trace_handler(
    State(state): State<Arc<AppState>>,
    Path((id, trace_id)): Path<(String, String)>,
) -> Result<Json<ExecutionTrace>, StatusCode> {
    let theater_root = state.workspaces_root.join(normalize_theater_dir(&id));
    let store = TraceStore::open(&theater_root).map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    match store.get_trace(&trace_id) {
        Ok(Some(trace)) => Ok(Json(trace)),
        Ok(None) => Err(StatusCode::NOT_FOUND),
        Err(_) => Err(StatusCode::INTERNAL_SERVER_ERROR),
    }
}

async fn list_approvals_handler(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
    Query(q): Query<LimitQuery>,
) -> Result<Json<Vec<HitlApprovalRecord>>, StatusCode> {
    let theater_root = state.workspaces_root.join(normalize_theater_dir(&id));
    let store = TraceStore::open(&theater_root).map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    store
        .list_approvals(q.limit.unwrap_or(50))
        .map(Json)
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)
}

async fn decide_approval_handler(
    State(state): State<Arc<AppState>>,
    Path((id, approval_id)): Path<(String, String)>,
    Json(payload): Json<DecideApprovalPayload>,
) -> Result<Json<HitlApprovalRecord>, (StatusCode, String)> {
    let theater_root = state.workspaces_root.join(normalize_theater_dir(&id));
    OrchestratorEngine::decide_approval(
        &theater_root,
        &approval_id,
        payload.decision,
        payload.override_payload,
        payload.gm_note,
    )
    .map(Json)
    .map_err(|e| (StatusCode::BAD_REQUEST, e.to_string()))
}

async fn list_evals_handler(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
) -> Json<Vec<EvalSuiteSummary>> {
    let theater_root = state.workspaces_root.join(normalize_theater_dir(&id));
    Json(EvalRunner::list_suites(&theater_root))
}

async fn run_eval_handler(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
    Json(payload): Json<RunEvalPayload>,
) -> Result<Json<EvalRunReport>, (StatusCode, String)> {
    let theater_root = state.workspaces_root.join(normalize_theater_dir(&id));
    EvalRunner::run_suite(&theater_root, &id, &payload.suite_id)
        .await
        .map(Json)
        .map_err(|e| (StatusCode::BAD_REQUEST, e.to_string()))
}

async fn get_global_providers_handler(
    State(state): State<Arc<AppState>>,
) -> Json<GlobalProvidersConfig> {
    Json(ConfigRegistry::load_global_providers(
        &state.workspaces_root,
    ))
}

async fn update_global_providers_handler(
    State(state): State<Arc<AppState>>,
    Json(payload): Json<GlobalProvidersConfig>,
) -> Result<Json<GlobalProvidersConfig>, (StatusCode, String)> {
    ConfigRegistry::save_global_providers(&state.workspaces_root, &payload)
        .map(Json)
        .map_err(|e| (StatusCode::BAD_REQUEST, e.to_string()))
}

#[derive(Deserialize)]
pub struct TestProviderPayload {
    pub provider: String,
    pub base_url: String,
    #[serde(default)]
    pub api_key: Option<String>,
    #[serde(default)]
    pub model_id: Option<String>,
}

#[derive(Serialize)]
pub struct TestProviderResponse {
    pub ok: bool,
    pub latency_ms: u64,
    pub models: Vec<String>,
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub n_ctx: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub total_slots: Option<usize>,
}

async fn list_presets_handler(State(state): State<Arc<AppState>>) -> Json<PresetsCatalog> {
    Json(ConfigRegistry::load_presets(&state.workspaces_root))
}

async fn save_preset_handler(
    State(state): State<Arc<AppState>>,
    Path(preset_id): Path<String>,
    Json(mut payload): Json<DeploymentPreset>,
) -> Result<Json<DeploymentPreset>, (StatusCode, String)> {
    payload.id = preset_id;
    ConfigRegistry::save_preset(&state.workspaces_root, payload)
        .map(Json)
        .map_err(|e| (StatusCode::BAD_REQUEST, e.to_string()))
}

async fn delete_preset_handler(
    State(state): State<Arc<AppState>>,
    Path(preset_id): Path<String>,
) -> Result<StatusCode, (StatusCode, String)> {
    ConfigRegistry::delete_preset(&state.workspaces_root, &preset_id)
        .map(|_| StatusCode::NO_CONTENT)
        .map_err(|e| (StatusCode::BAD_REQUEST, e.to_string()))
}

async fn reset_preset_handler(
    State(state): State<Arc<AppState>>,
    Path(preset_id): Path<String>,
) -> Result<Json<DeploymentPreset>, (StatusCode, String)> {
    ConfigRegistry::reset_builtin_preset(&state.workspaces_root, &preset_id)
        .map(Json)
        .map_err(|e| (StatusCode::BAD_REQUEST, e.to_string()))
}

async fn apply_preset_handler(
    State(state): State<Arc<AppState>>,
    Path((id, preset_id)): Path<(String, String)>,
) -> Result<Json<Vec<ResolvedAgentInfo>>, (StatusCode, String)> {
    let (theater_path, manifest) = resolve_theater_root(&state, &id);
    if !theater_path.exists() {
        return Err((
            StatusCode::NOT_FOUND,
            format!("Univers introuvable: {}", id),
        ));
    }
    ConfigRegistry::apply_preset_to_theater(
        &state.workspaces_root,
        &theater_path,
        manifest.as_ref(),
        &preset_id,
    )
    .map(Json)
    .map_err(|e| (StatusCode::BAD_REQUEST, e.to_string()))
}

async fn test_provider_handler(
    Json(payload): Json<TestProviderPayload>,
) -> Json<TestProviderResponse> {
    let started = std::time::Instant::now();
    let prov = payload.provider.trim().to_ascii_lowercase();
    let raw_base = payload.base_url.trim().trim_end_matches('/');
    let base = if matches!(prov.as_str(), "llamacpp" | "llamacpp_embeddings")
        && !raw_base.is_empty()
        && !raw_base.ends_with("/v1")
    {
        format!("{}/v1", raw_base)
    } else {
        raw_base.to_string()
    };

    if prov == "llamacpp_embeddings" {
        let model = payload
            .model_id
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("bge-m3");
        let embed_client = SouffleurClient::new(true);
        let probe_input = vec!["dramatis embedding health probe".to_string()];
        return match embed_client.embed(&base, model, &probe_input).await {
            Ok(vecs) => {
                let dims = vecs.first().map(|v| v.len()).unwrap_or(0);
                Json(TestProviderResponse {
                    ok: dims > 0,
                    latency_ms: started.elapsed().as_millis() as u64,
                    models: vec![model.to_string()],
                    message: if dims > 0 {
                        format!("Serveur d'embeddings actif (dimension {})", dims)
                    } else {
                        "Réponse vide du serveur d'embeddings".to_string()
                    },
                    n_ctx: None,
                    total_slots: None,
                })
            }
            Err(e) => Json(TestProviderResponse {
                ok: false,
                latency_ms: started.elapsed().as_millis() as u64,
                models: vec![],
                message: format!("Serveur d'embeddings injoignable : {}", e),
                n_ctx: None,
                total_slots: None,
            }),
        };
    }

    let url = format!("{}/models", base);

    let resolved_key = payload
        .api_key
        .as_deref()
        .map(str::trim)
        .filter(|k| !k.is_empty())
        .map(str::to_string)
        .or_else(|| match prov.as_str() {
            "gemini" => std::env::var("GEMINI_API_KEY").ok(),
            "openrouter" => std::env::var("OPENROUTER_API_KEY").ok(),
            _ => None,
        });

    let client = match reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(8))
        .build()
    {
        Ok(c) => c,
        Err(e) => {
            return Json(TestProviderResponse {
                ok: false,
                latency_ms: started.elapsed().as_millis() as u64,
                models: vec![],
                message: format!("Erreur client HTTP: {}", e),
                n_ctx: None,
                total_slots: None,
            });
        }
    };

    let mut req = client.get(&url);
    if let Some(key) = &resolved_key {
        req = req.header("Authorization", format!("Bearer {}", key));
    }
    if base.to_ascii_lowercase().contains("openrouter.ai") {
        req = req
            .header("HTTP-Referer", "http://127.0.0.1:4780")
            .header("X-Title", "Dramatis Agentic RPG Harness");
    }

    let llama_props = if prov == "llamacpp" {
        Some(SouffleurClient::new(true).probe_llamacpp_props(&base).await)
    } else {
        None
    };

    match req.send().await {
        Ok(resp) => {
            let status = resp.status();
            let latency_ms = started.elapsed().as_millis() as u64;
            if !status.is_success() {
                if let Some(props) = llama_props.as_ref().filter(|p| p.healthy) {
                    let models = props.model_id.iter().cloned().collect::<Vec<_>>();
                    return Json(TestProviderResponse {
                        ok: true,
                        latency_ms,
                        models,
                        message: "llama-server actif (via /props)".to_string(),
                        n_ctx: props.n_ctx,
                        total_slots: props.total_slots,
                    });
                }
                let err_body = resp.text().await.unwrap_or_default();
                let short_err: String = err_body.chars().take(180).collect();
                return Json(TestProviderResponse {
                    ok: false,
                    latency_ms,
                    models: vec![],
                    message: format!("HTTP {} — {}", status.as_u16(), short_err),
                    n_ctx: None,
                    total_slots: None,
                });
            }

            let mut models = Vec::new();
            if let Ok(v) = resp.json::<serde_json::Value>().await {
                if let Some(arr) = v["data"].as_array() {
                    for m in arr {
                        if let Some(id) = m["id"].as_str() {
                            models.push(id.to_string());
                        }
                    }
                }
            }
            if models.is_empty() {
                if let Some(mid) = llama_props.as_ref().and_then(|p| p.model_id.clone()) {
                    models.push(mid);
                }
            }
            models.sort();
            Json(TestProviderResponse {
                ok: true,
                latency_ms,
                message: format!(
                    "Connexion réussie ({} modèle(s) accessible(s))",
                    models.len()
                ),
                models,
                n_ctx: llama_props.as_ref().and_then(|p| p.n_ctx),
                total_slots: llama_props.as_ref().and_then(|p| p.total_slots),
            })
        }
        Err(e) => {
            if let Some(props) = llama_props.as_ref().filter(|p| p.healthy) {
                let models = props.model_id.iter().cloned().collect::<Vec<_>>();
                return Json(TestProviderResponse {
                    ok: true,
                    latency_ms: started.elapsed().as_millis() as u64,
                    models,
                    message: "llama-server actif (via /health & /props)".to_string(),
                    n_ctx: props.n_ctx,
                    total_slots: props.total_slots,
                });
            }
            Json(TestProviderResponse {
                ok: false,
                latency_ms: started.elapsed().as_millis() as u64,
                models: vec![],
                message: format!("Erreur réseau : {}", e),
                n_ctx: None,
                total_slots: None,
            })
        }
    }
}
