use axum::{
    extract::{DefaultBodyLimit, Path, Query, State},
    http::{header, StatusCode, Uri},
    response::IntoResponse,
    routing::{get, post},
    Json, Router,
};
use rust_embed::RustEmbed;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::net::SocketAddr;
use std::path::PathBuf;
use std::sync::Arc;
use tower_http::cors::CorsLayer;
use tower_http::trace::TraceLayer;
use tracing::info;

mod orchestrator_routes;
mod users_routes;

use dramatis_gateway::SouffleurClient;
use dramatis_orchestrator::{ConfigRegistry, OrchestratorEngine, WorkflowRequest};

use dramatis_core::{
    acl::Role,
    alliance::{AllianceState, DowntimeActivity, DowntimeEngine, DowntimeResolutionResult},
    artificer::{ArtificerEngine, HermeticCraftInput, HermeticCraftVerdict},
    creation::{
        ArsMagicaCreationInput, CharacterCreationEngine, CreationValidationResult,
        ShadowrunPriorityInput,
    },
    database::TheaterDatabaseInitializer,
    epistemic::EpistemicFilter,
    ledger::PartyLedger,
    mcp::{McpRegistry, McpToolSpec},
    persona::{HealthMonitor, PersonaState},
    psyche::{NegotiationLimits, PsycheProfile, VoiceConfig},
    snapshot::TheaterSnapshotManager,
    source_tags::{SourceTagRegistry, TagDefinition},
    theater::{TheaterManifest, TheaterWorkspace},
    users::{UserRole, UserStore},
};
use dramatis_ingest::{MarkdownDocParser, ReconciliationDiffEngine, SectionNode, TableDiffReport};
use dramatis_machina::{
    AdvancedDiceParser, AdvancedRollResult, ArsMagicaStressResult, DiceEngine, DiceRollResult,
    EdgeEvaluationInput, EdgeEvaluationResult, MonteCarloSimulator, MonteCarloSummary, RhaiSandbox,
    ShadowrunPoolResult, SystemSchema, TacticalEdgeEngine,
};
use dramatis_rag::{
    ArchivistHistoryStore, ArchivistVerdict, AutoWikilinker, CampaignChronicler, Citation,
    EntityResolutionResult, EntityResolver, HybridBatchDoc, HybridSearchEngine, HybridSearchResult,
    MysteriesBoard, NonDestructiveWikiPatcher, SessionDebrief,
};
use dramatis_stage::{
    ChannelType, DeterministicInterceptionEngine, InterceptionHook, InterceptionVerdict,
    MechanicalIntention, MechanicalResolution, SceneTopology, SessionEventLogger, SessionLogEntry,
    StageChannelRouter, StageResolutionGate, TacticalTag, TacticalZone, ZoneId,
};

#[derive(RustEmbed)]
#[folder = "../../web-ui/dist/"]
struct Asset;

#[derive(Clone)]
pub struct AppState {
    pub workspaces_root: PathBuf,
}

fn normalize_theater_dir(id: &str) -> String {
    if id.ends_with(".dramatis") {
        id.to_string()
    } else {
        format!("{}.dramatis", id)
    }
}

#[derive(Serialize)]
pub struct HealthResponse {
    pub status: &'static str,
    pub version: &'static str,
    pub product: &'static str,
}

// ============================================================================
// MODULE 4 : MACHINA & DICE HANDLERS
// ============================================================================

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

async fn roll_standard_handler(Json(payload): Json<RollStandardRequest>) -> Json<DiceRollResult> {
    Json(DiceEngine::roll_standard(
        payload.count,
        payload.sides,
        payload.modifier,
    ))
}

async fn roll_shadowrun_handler(
    Json(payload): Json<RollShadowrunRequest>,
) -> Json<ShadowrunPoolResult> {
    Json(DiceEngine::roll_shadowrun(payload.pool_size))
}

async fn roll_ars_magica_handler(
    Json(payload): Json<RollArsMagicaRequest>,
) -> Json<ArsMagicaStressResult> {
    Json(DiceEngine::roll_ars_magica_stress(payload.botch_dice))
}

async fn roll_expression_handler(
    Json(payload): Json<RollExpressionRequest>,
) -> Result<Json<AdvancedRollResult>, StatusCode> {
    let res = AdvancedDiceParser::parse_and_roll(&payload.expression)
        .map_err(|_| StatusCode::BAD_REQUEST)?;
    Ok(Json(res))
}

async fn simulate_standard_handler(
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

async fn simulate_shadowrun_handler(
    Json(payload): Json<SimulateShadowrunRequest>,
) -> Json<MonteCarloSummary> {
    let iters = payload.iterations.unwrap_or(10_000);
    Json(MonteCarloSimulator::simulate_shadowrun_hits(
        payload.pool_size,
        payload.threshold_hits,
        iters,
    ))
}

async fn evaluate_tactical_edge_handler(
    Json(payload): Json<EdgeEvaluationInput>,
) -> Json<EdgeEvaluationResult> {
    Json(TacticalEdgeEngine::evaluate_edge(&payload))
}

async fn evaluate_rhai_handler(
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

async fn get_system_schema_handler(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
) -> Result<Json<SystemSchema>, StatusCode> {
    let schema_path = state
        .workspaces_root
        .join(normalize_theater_dir(&id))
        .join("02_machina/system_schema.json");
    if schema_path.exists() {
        let schema = SystemSchema::load_from_file(&schema_path)
            .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
        Ok(Json(schema))
    } else {
        Err(StatusCode::NOT_FOUND)
    }
}

#[derive(Serialize)]
pub struct SqlTableCatalogEntry {
    pub table_name: String,
    pub description: String,
    pub ddl_schema: String,
    pub proxy_markdown: String,
    pub row_count: i64,
}

async fn list_sql_tables_handler(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
) -> Result<Json<Vec<SqlTableCatalogEntry>>, StatusCode> {
    let tables_db = state
        .workspaces_root
        .join(normalize_theater_dir(&id))
        .join("02_machina/tables.sqlite");
    if !tables_db.exists() {
        return Ok(Json(Vec::new()));
    }
    let conn =
        rusqlite::Connection::open(tables_db).map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    let mut stmt = conn
        .prepare("SELECT table_name, COALESCE(description,''), COALESCE(ddl_schema,''), COALESCE(proxy_markdown,''), row_count FROM table_metadata")
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    let rows = stmt
        .query_map([], |r| {
            Ok(SqlTableCatalogEntry {
                table_name: r.get(0)?,
                description: r.get(1)?,
                ddl_schema: r.get(2)?,
                proxy_markdown: r.get(3)?,
                row_count: r.get(4)?,
            })
        })
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    let mut out = Vec::new();
    for r in rows.flatten() {
        out.push(r);
    }
    Ok(Json(out))
}

// ============================================================================
// MODULE 1 : THEATER, SNAPSHOTS, CHRONOS & HANDOUT EXPORTS
// ============================================================================

#[derive(Deserialize)]
pub struct CreateTheaterRequest {
    pub id: String,
    pub manifest: Option<TheaterManifest>,
}

#[derive(Deserialize)]
pub struct CreateSnapshotRequest {
    pub message: String,
}

#[derive(Deserialize)]
pub struct RollbackSnapshotRequest {
    pub commit_hash: String,
}

#[derive(Serialize)]
pub struct SnapshotEntry {
    pub commit_hash: String,
    pub message: String,
}

#[derive(Deserialize)]
pub struct ExportHandoutRequest {
    pub title: String,
    pub markdown_content: String,
    pub role: Role,
    pub actor_id: Option<String>,
}

#[derive(Serialize)]
pub struct ExportHandoutResponse {
    pub html: String,
    pub sanitized_markdown: String,
}

#[derive(Deserialize)]
pub struct AdvanceChronosRequest {
    pub mode: String, // "rounds", "seconds", "season"
    pub amount: Option<u32>,
}

async fn list_snapshots_handler(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
) -> Result<Json<Vec<SnapshotEntry>>, StatusCode> {
    let theater_path = state.workspaces_root.join(normalize_theater_dir(&id));
    let mgr = TheaterSnapshotManager::new(theater_path);
    let raw = mgr.list_snapshots(25).unwrap_or_default();
    let entries = raw
        .into_iter()
        .map(|(commit_hash, message)| SnapshotEntry {
            commit_hash,
            message,
        })
        .collect();
    Ok(Json(entries))
}

async fn create_snapshot_handler(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
    Json(payload): Json<CreateSnapshotRequest>,
) -> Result<Json<SnapshotEntry>, StatusCode> {
    let theater_path = state.workspaces_root.join(normalize_theater_dir(&id));
    let mgr = TheaterSnapshotManager::new(theater_path);
    let commit_hash = mgr
        .create_snapshot(&payload.message)
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    Ok(Json(SnapshotEntry {
        commit_hash,
        message: payload.message,
    }))
}

async fn rollback_snapshot_handler(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
    Json(payload): Json<RollbackSnapshotRequest>,
) -> Result<StatusCode, StatusCode> {
    let theater_path = state.workspaces_root.join(normalize_theater_dir(&id));
    let mgr = TheaterSnapshotManager::new(theater_path);
    mgr.rollback_to(&payload.commit_hash)
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    Ok(StatusCode::OK)
}

async fn export_handout_handler(
    Json(payload): Json<ExportHandoutRequest>,
) -> Json<ExportHandoutResponse> {
    let sanitized_markdown = EpistemicFilter::sanitize_markdown(
        &payload.markdown_content,
        payload.role,
        payload.actor_id.as_deref(),
    );
    let html = EpistemicFilter::render_handout_html(
        &payload.title,
        &payload.markdown_content,
        payload.role,
        payload.actor_id.as_deref(),
    );
    Json(ExportHandoutResponse {
        html,
        sanitized_markdown,
    })
}

async fn advance_chronos_handler(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
    Json(payload): Json<AdvanceChronosRequest>,
) -> Result<Json<TheaterManifest>, StatusCode> {
    let theater_path = state.workspaces_root.join(normalize_theater_dir(&id));
    let mut ws = TheaterWorkspace::open(&theater_path).map_err(|_| StatusCode::NOT_FOUND)?;

    match payload.mode.as_str() {
        "season" => {
            ws.manifest.chronos.advance_season();
        }
        "seconds" => {
            ws.manifest
                .chronos
                .advance_seconds(payload.amount.unwrap_or(60) as i64);
        }
        _ => {
            ws.manifest
                .chronos
                .advance_rounds(payload.amount.unwrap_or(1));
        }
    }

    let yaml =
        serde_yaml::to_string(&ws.manifest).map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    std::fs::write(theater_path.join("theater.yaml"), yaml)
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    Ok(Json(ws.manifest))
}

// ============================================================================
// MODULE 2 & 3 : INGEST, WIKI, HYBRID RAG & ARCHIVIST / CHRONICLER
// ============================================================================

#[derive(Deserialize)]
pub struct IngestMarkdownRequest {
    pub doc_id: String,
    pub title: String,
    pub category: String,
    pub markdown_content: String,
}

#[derive(Deserialize)]
pub struct UploadSourceRequest {
    pub file_name: String,
    pub content: String,
    pub is_base64: Option<bool>,
    #[serde(default)]
    pub tags: Option<Vec<String>>,
}

#[derive(Serialize)]
pub struct UploadSourceResponse {
    pub file_name: String,
    pub relative_path: String,
    pub size_bytes: usize,
    pub sections_indexed: usize,
    pub resolution: String,
    pub tags: Vec<String>,
}

#[derive(Serialize)]
pub struct IngestMarkdownResponse {
    pub doc_id: String,
    pub sections_extracted: usize,
    pub tables_extracted: usize,
    pub resolution: String,
    pub wikilinked_preview: String,
}

#[derive(Deserialize)]
pub struct PatchWikiSectionRequest {
    pub relative_path: String,
    pub section_heading: String,
    pub new_content: String,
}

#[derive(Deserialize)]
pub struct HybridSearchRequest {
    pub query: String,
    pub limit: Option<usize>,
}

#[derive(Deserialize)]
pub struct ArchivistQueryRequest {
    pub query: String,
    pub selected_sources: Option<Vec<String>>,
    pub preferred_model: Option<String>,
    #[serde(default)]
    pub user_id: Option<String>,
    #[serde(default)]
    pub conversation_id: Option<String>,
    #[serde(default)]
    pub history_turns: Option<usize>,
    #[serde(default)]
    pub deep_mode: bool,
    #[serde(default)]
    pub reasoning_mode: Option<String>,
}

#[derive(Serialize, Deserialize, Clone)]
pub struct AttachedEntityCard {
    pub kind: String, // "pc" | "npc" | "item"
    pub id: Option<String>,
    pub name: String,
    pub archetype: Option<String>,
    pub theater_system: Option<String>,
    pub description: String,
    pub background: String,
    pub sheet_data: serde_json::Value,
    pub item_meta: Option<serde_json::Value>,
    pub source_origin: String, // "stored" | "extracted"
}

#[derive(Serialize)]
pub struct ArchivistQueryApiResponse {
    #[serde(flatten)]
    pub verdict: ArchivistVerdict,
    pub conversation_id: String,
    #[serde(default)]
    pub attached_entities: Vec<AttachedEntityCard>,
}

#[derive(Serialize)]
pub struct WikiNoteEntry {
    pub slug: String,
    pub category: String,
    pub relative_path: String,
    pub content: String,
}

async fn ingest_markdown_handler(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
    Json(payload): Json<IngestMarkdownRequest>,
) -> Result<Json<IngestMarkdownResponse>, StatusCode> {
    let theater_path = state.workspaces_root.join(normalize_theater_dir(&id));
    let _ws = TheaterWorkspace::open(&theater_path).map_err(|_| StatusCode::NOT_FOUND)?;

    let sections: Vec<SectionNode> = MarkdownDocParser::parse(&payload.markdown_content);
    let tables_count: usize = sections.iter().map(|s| s.tables.len()).sum();

    let kg_path = theater_path.join("04_index/knowledge_graph.sqlite");
    let res = EntityResolver::resolve(&kg_path, &payload.title, &[])
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    let resolution_label = match &res {
        EntityResolutionResult::MergeWithExisting {
            canonical_title,
            score,
            ..
        } => {
            format!(
                "MergeWithExisting ({}, score {:.2})",
                canonical_title, score
            )
        }
        EntityResolutionResult::CreateNew { proposed_title } => {
            format!("CreateNew ({})", proposed_title)
        }
        EntityResolutionResult::HumanReviewRequired {
            candidate_title,
            score,
            ..
        } => {
            format!(
                "HumanReviewRequired ({}, score {:.2})",
                candidate_title, score
            )
        }
    };

    // Index in HybridSearchEngine & Knowledge Graph
    let index_dir = theater_path.join("04_index");
    let mut engine = HybridSearchEngine::open_or_create(&index_dir, &theater_path)
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    let rel_path = format!("01_wiki/{}/{}.md", payload.category, payload.doc_id);
    engine
        .upsert_graph_entity(
            &payload.doc_id,
            &payload.title,
            &payload.category,
            &rel_path,
            &payload
                .markdown_content
                .chars()
                .take(240)
                .collect::<String>(),
        )
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    let mut batch_doc = HybridBatchDoc {
        doc_id: payload.doc_id.clone(),
        title: payload.title.clone(),
        body: payload.markdown_content.clone(),
        source_path: rel_path.clone(),
        page: Some(1),
        embedding: None,
    };
    let (embs, embed_model, _) = compute_batch_embeddings(
        &state.workspaces_root,
        &[payload
            .markdown_content
            .chars()
            .take(2000)
            .collect::<String>()],
    )
    .await;
    if let Some(Some(vec)) = embs.into_iter().next() {
        batch_doc.embedding = Some(vec);
    }

    engine
        .index_documents_batch(&[batch_doc], &embed_model)
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    // Save Wiki file on disk
    let full_wiki_path = theater_path.join(&rel_path);
    if let Some(parent) = full_wiki_path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    std::fs::write(&full_wiki_path, &payload.markdown_content)
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    let mut entity_map = HashMap::new();
    entity_map.insert(payload.title.clone(), vec![payload.doc_id.clone()]);
    let linker = AutoWikilinker::new(entity_map);
    let wikilinked_preview = linker.link_text(&payload.markdown_content);

    Ok(Json(IngestMarkdownResponse {
        doc_id: payload.doc_id,
        sections_extracted: sections.len(),
        tables_extracted: tables_count,
        resolution: resolution_label,
        wikilinked_preview,
    }))
}

#[derive(Serialize)]
pub struct ImportStatusResponse {
    pub stage: String,
    pub detail: String,
    pub page_current: usize,
    pub page_total: usize,
}

fn write_import_status(
    theater_path: &std::path::Path,
    stage: &str,
    detail: &str,
    page_current: usize,
    page_total: usize,
) {
    let idx_dir = theater_path.join("04_index");
    let _ = std::fs::create_dir_all(&idx_dir);
    let payload = serde_json::json!({
        "stage": stage,
        "detail": detail,
        "page_current": page_current,
        "page_total": page_total,
    });
    let _ = std::fs::write(idx_dir.join("import_status.json"), payload.to_string());
}

fn clear_import_status(theater_path: &std::path::Path) {
    let _ = std::fs::remove_file(theater_path.join("04_index/import_status.json"));
}

async fn get_import_status_handler(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
) -> Json<ImportStatusResponse> {
    let theater_path = state.workspaces_root.join(normalize_theater_dir(&id));
    let status_path = theater_path.join("04_index/import_status.json");
    if let Ok(raw) = std::fs::read_to_string(status_path) {
        if let Ok(v) = serde_json::from_str::<serde_json::Value>(&raw) {
            return Json(ImportStatusResponse {
                stage: v
                    .get("stage")
                    .and_then(|s| s.as_str())
                    .unwrap_or("idle")
                    .to_string(),
                detail: v
                    .get("detail")
                    .and_then(|s| s.as_str())
                    .unwrap_or("")
                    .to_string(),
                page_current: v.get("page_current").and_then(|n| n.as_u64()).unwrap_or(0) as usize,
                page_total: v.get("page_total").and_then(|n| n.as_u64()).unwrap_or(0) as usize,
            });
        }
    }
    Json(ImportStatusResponse {
        stage: "idle".to_string(),
        detail: String::new(),
        page_current: 0,
        page_total: 0,
    })
}

struct ImportStatusGuard(std::path::PathBuf);
impl Drop for ImportStatusGuard {
    fn drop(&mut self) {
        clear_import_status(&self.0);
    }
}

async fn upload_source_file_handler(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
    Json(payload): Json<UploadSourceRequest>,
) -> Result<Json<UploadSourceResponse>, StatusCode> {
    let theater_path = state.workspaces_root.join(normalize_theater_dir(&id));
    let _ws = TheaterWorkspace::open(&theater_path).map_err(|_| StatusCode::NOT_FOUND)?;

    let sources_dir = theater_path.join("00_sources");
    std::fs::create_dir_all(&sources_dir).map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    let safe_file_name = payload.file_name.trim();
    if safe_file_name.is_empty() {
        return Err(StatusCode::BAD_REQUEST);
    }

    let source_path = sources_dir.join(safe_file_name);
    let bytes = if payload.is_base64.unwrap_or(false) {
        use base64::Engine;
        base64::engine::general_purpose::STANDARD
            .decode(payload.content.as_bytes())
            .map_err(|_| StatusCode::BAD_REQUEST)?
    } else {
        payload.content.as_bytes().to_vec()
    };

    std::fs::write(&source_path, &bytes).map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    let rel_path = format!("00_sources/{}", safe_file_name);
    let doc_id = safe_file_name
        .to_lowercase()
        .replace(|c: char| !c.is_alphanumeric() && c != '.', "_");

    // Extract text for indexing: if PDF, use non-blocking PdfDocParser (with PyMuPDF/RapidOCR + cache), otherwise parse as markdown
    let ext = source_path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_lowercase();

    let _status_guard = ImportStatusGuard(theater_path.clone());
    write_import_status(
        &theater_path,
        "extracting",
        &format!("Extraction du texte de « {} »…", safe_file_name),
        0,
        0,
    );

    let text_content = if ext == "pdf" {
        let src_clone = source_path.clone();
        tokio::task::spawn_blocking(move || {
            dramatis_ingest::PdfDocParser::extract_text(&src_clone).unwrap_or_default()
        })
        .await
        .unwrap_or_default()
    } else {
        String::from_utf8_lossy(&bytes).to_string()
    };

    write_import_status(
        &theater_path,
        "indexing",
        "Découpage du document et mise en mémoire…",
        0,
        0,
    );

    let kg_path = theater_path.join("04_index/knowledge_graph.sqlite");
    let res = EntityResolver::resolve(&kg_path, safe_file_name, &[])
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    let resolution_label = match &res {
        EntityResolutionResult::MergeWithExisting {
            canonical_title,
            score,
            ..
        } => {
            format!(
                "MergeWithExisting ({}, score {:.2})",
                canonical_title, score
            )
        }
        EntityResolutionResult::CreateNew { proposed_title } => {
            format!("CreateNew ({})", proposed_title)
        }
        EntityResolutionResult::HumanReviewRequired {
            candidate_title,
            score,
            ..
        } => {
            format!(
                "HumanReviewRequired ({}, score {:.2})",
                candidate_title, score
            )
        }
    };

    let index_dir = theater_path.join("04_index");
    let mut engine = HybridSearchEngine::open_or_create(&index_dir, &theater_path)
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    let _ = engine.upsert_graph_entity(
        &doc_id,
        safe_file_name,
        "sources",
        &rel_path,
        &text_content.chars().take(240).collect::<String>(),
    );

    // Index sections or windowed PDF chunks into Tantivy & binary SQLite vectors in a single batch commit
    let mut batch_docs = build_hybrid_batch_docs(&doc_id, safe_file_name, &rel_path, &text_content);
    let indexed_count = batch_docs.len();

    let embed_inputs: Vec<String> = batch_docs
        .iter()
        .map(|d| d.body.chars().take(1200).collect::<String>())
        .collect();
    write_import_status(
        &theater_path,
        "indexing",
        &format!(
            "Mise en mémoire de {} section(s) pour l'Archiviste…",
            batch_docs.len()
        ),
        0,
        0,
    );
    let (embs, embed_model, _) =
        compute_batch_embeddings(&state.workspaces_root, &embed_inputs).await;
    for (doc, emb) in batch_docs.iter_mut().zip(embs) {
        doc.embedding = emb;
    }

    let _ = engine.index_documents_batch(&batch_docs, &embed_model);
    clear_import_status(&theater_path);

    let initial_tags = payload
        .tags
        .as_ref()
        .filter(|v| !v.is_empty())
        .cloned()
        .unwrap_or_else(|| {
            SourceTagRegistry::infer_tags_for_source(safe_file_name, Some(&text_content))
        });
    let saved_tags = SourceTagRegistry::set_file_tags(&theater_path, safe_file_name, initial_tags)
        .unwrap_or_default();

    Ok(Json(UploadSourceResponse {
        file_name: safe_file_name.to_string(),
        relative_path: rel_path,
        size_bytes: bytes.len(),
        sections_indexed: indexed_count,
        resolution: resolution_label,
        tags: saved_tags,
    }))
}

async fn list_wiki_notes_handler(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
) -> Result<Json<Vec<WikiNoteEntry>>, StatusCode> {
    let theater_path = state.workspaces_root.join(normalize_theater_dir(&id));
    let wiki_root = theater_path.join("01_wiki");
    let mut notes = Vec::new();

    if let Ok(cats) = std::fs::read_dir(&wiki_root) {
        for cat_entry in cats.flatten() {
            if cat_entry.file_type().map(|t| t.is_dir()).unwrap_or(false) {
                let category = cat_entry.file_name().to_string_lossy().to_string();
                if let Ok(files) = std::fs::read_dir(cat_entry.path()) {
                    for file in files.flatten() {
                        let p = file.path();
                        if p.extension().and_then(|e| e.to_str()) == Some("md") {
                            let slug = p
                                .file_stem()
                                .and_then(|s| s.to_str())
                                .unwrap_or("note")
                                .to_string();
                            let content = std::fs::read_to_string(&p).unwrap_or_default();
                            notes.push(WikiNoteEntry {
                                slug: slug.clone(),
                                category: category.clone(),
                                relative_path: format!("01_wiki/{}/{}.md", category, slug),
                                content,
                            });
                        }
                    }
                }
            }
        }
    }

    Ok(Json(notes))
}

async fn patch_wiki_section_handler(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
    Json(payload): Json<PatchWikiSectionRequest>,
) -> Result<Json<WikiNoteEntry>, StatusCode> {
    let theater_path = state.workspaces_root.join(normalize_theater_dir(&id));
    let target_file = theater_path.join(&payload.relative_path);
    let existing = std::fs::read_to_string(&target_file).map_err(|_| StatusCode::NOT_FOUND)?;

    let patched = NonDestructiveWikiPatcher::patch_markdown(
        &existing,
        &payload.section_heading,
        &payload.new_content,
    );

    std::fs::write(&target_file, &patched).map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    Ok(Json(WikiNoteEntry {
        slug: target_file
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("note")
            .to_string(),
        category: "wiki".to_string(),
        relative_path: payload.relative_path,
        content: patched,
    }))
}

async fn search_hybrid_handler(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
    Json(payload): Json<HybridSearchRequest>,
) -> Result<Json<Vec<HybridSearchResult>>, StatusCode> {
    let theater_path = state.workspaces_root.join(normalize_theater_dir(&id));
    let index_dir = theater_path.join("04_index");
    let engine = HybridSearchEngine::open_or_create(&index_dir, &theater_path)
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    let hits = engine
        .search_hybrid(&payload.query, None, payload.limit.unwrap_or(5))
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    Ok(Json(hits))
}

#[derive(Serialize)]
pub struct SourceFileEntry {
    pub file_name: String,
    pub relative_path: String,
    pub size_bytes: u64,
    pub file_type: String,
    pub tags: Vec<String>,
    pub page_count: Option<u32>,
    pub document_type: String,
    pub thumbnail_url: Option<String>,
    pub ocr_processed: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct CachedPdfSourceMeta {
    pub page_count: u32,
    pub has_text_layer: bool,
}

fn percent_encode_segment(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for b in input.as_bytes() {
        let ch = *b;
        if ch.is_ascii_alphanumeric() || matches!(ch, b'-' | b'_' | b'.' | b'~') {
            out.push(ch as char);
        } else {
            out.push_str(&format!("%{:02X}", ch));
        }
    }
    out
}

fn locate_pdf_meta_script() -> Option<PathBuf> {
    let direct = PathBuf::from("scripts/pdf_meta_thumb.py");
    if direct.exists() {
        return Some(direct);
    }
    let manifest_rel =
        PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../scripts/pdf_meta_thumb.py");
    if manifest_rel.exists() {
        return Some(manifest_rel);
    }
    if let Ok(exe) = std::env::current_exe() {
        for ancestor in exe.ancestors().take(5) {
            let candidate = ancestor.join("scripts/pdf_meta_thumb.py");
            if candidate.exists() {
                return Some(candidate);
            }
        }
    }
    None
}

fn infer_document_type(file_name: &str, file_type: &str, tags: &[String]) -> String {
    let lower = file_name.to_lowercase();
    if lower.contains("bestiaire")
        || lower.contains("monster")
        || lower.contains("monstres")
        || lower.contains("creature")
    {
        return "Bestiaire".to_string();
    }
    if tags.iter().any(|t| t == "campaign")
        || lower.contains("strahd")
        || lower.contains("campagne")
        || lower.contains("scenario")
        || lower.contains("scénario")
        || lower.contains("aventure")
        || lower.contains("malediction")
        || lower.contains("malédiction")
    {
        return "Campagne / Scénario".to_string();
    }
    if tags.iter().any(|t| t == "rules")
        || lower.contains("manuel")
        || lower.contains("players")
        || lower.contains("player's")
        || lower.contains("core")
        || lower.contains("phb")
        || lower.contains("regles")
        || lower.contains("règles")
    {
        return "Livre de règles".to_string();
    }
    if lower.contains("xanathar")
        || lower.contains("tasha")
        || lower.contains("guide")
        || lower.contains("chaudron")
        || lower.contains("supplement")
        || lower.contains("supplément")
        || lower.contains("compagnon")
        || lower.contains("hermes")
    {
        return "Supplément".to_string();
    }
    if tags.iter().any(|t| t == "sheets_aids") {
        return "Aide de jeu".to_string();
    }
    if tags.iter().any(|t| t == "lore" || t == "background") {
        return "Lore / Univers".to_string();
    }
    if matches!(file_type.to_lowercase().as_str(), "md" | "txt") {
        return "Note / Texte".to_string();
    }
    "Document".to_string()
}

fn get_or_build_pdf_meta(
    theater_path: &std::path::Path,
    pdf_path: &std::path::Path,
    file_name: &str,
    size_bytes: u64,
) -> (Option<u32>, bool, bool) {
    let meta_dir = theater_path.join("04_index").join("source_meta_cache");
    let meta_path = meta_dir.join(format!("{}.{}.json", file_name, size_bytes));
    let thumb_dir = theater_path.join("04_index").join("thumbnails");
    let thumb_path = thumb_dir.join(format!("{}.{}.jpg", file_name, size_bytes));
    let ocr_cache_dir = theater_path.join("04_index").join("ocr_cache");
    let ocr_txt = ocr_cache_dir.join(format!("{}.{}.txt", file_name, size_bytes));
    let ocr_marker = ocr_cache_dir.join(format!("{}.{}.ocr", file_name, size_bytes));

    let compute_ocr = |has_text_layer: bool| -> bool {
        ocr_marker.exists() || (!has_text_layer && ocr_txt.exists())
    };

    if let Ok(raw) = std::fs::read_to_string(&meta_path) {
        if let Ok(parsed) = serde_json::from_str::<CachedPdfSourceMeta>(&raw) {
            if thumb_path.exists() || parsed.page_count == 0 {
                return (
                    Some(parsed.page_count),
                    thumb_path.exists(),
                    compute_ocr(parsed.has_text_layer),
                );
            }
        }
    }

    if let Some(script) = locate_pdf_meta_script() {
        for py_cmd in ["python", "py"] {
            if let Ok(output) = std::process::Command::new(py_cmd)
                .arg(&script)
                .arg(pdf_path)
                .arg(&thumb_path)
                .output()
            {
                if output.status.success() {
                    let stdout_str = String::from_utf8_lossy(&output.stdout);
                    if let Ok(parsed) =
                        serde_json::from_str::<CachedPdfSourceMeta>(stdout_str.trim())
                    {
                        let _ = std::fs::create_dir_all(&meta_dir);
                        if let Ok(serialized) = serde_json::to_string(&parsed) {
                            let _ = std::fs::write(&meta_path, serialized);
                        }
                        return (
                            Some(parsed.page_count),
                            thumb_path.exists(),
                            compute_ocr(parsed.has_text_layer),
                        );
                    }
                }
            }
        }
    }

    (None, thumb_path.exists(), ocr_marker.exists())
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CachedGameSummary {
    pub summary: String,
    pub generated_at: String,
    pub model_used: Option<String>,
    pub sources_fingerprint: String,
    pub citations: Vec<Citation>,
    pub generated_by_archivist: bool,
}

#[derive(Serialize)]
pub struct TheaterSignalSheet {
    pub theater_id: String,
    pub name: String,
    pub system_preset: String,
    pub privacy_mode: String,
    pub default_language: String,
    pub sources_count: usize,
    pub wiki_count: usize,
    pub personae_count: usize,
    pub tables_count: usize,
    pub plays_count: usize,
    pub current_season: String,
    pub aura_or_matrix: String,
    pub agent_curator_summary: String,
    pub summary_generated_by_archivist: bool,
    pub summary_model_used: Option<String>,
    pub summary_generated_at: Option<String>,
    pub summary_stale: bool,
    #[serde(default)]
    pub hero_background: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub proposed_hero_background: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub proposed_hero_label: Option<String>,
}

async fn list_sources_handler(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
) -> Result<Json<Vec<SourceFileEntry>>, StatusCode> {
    let theater_path = state.workspaces_root.join(normalize_theater_dir(&id));
    let sources_dir = theater_path.join("00_sources");
    let tag_catalog = SourceTagRegistry::load(&theater_path);

    let mut raw_items: Vec<(PathBuf, String, String, u64, Vec<String>)> = Vec::new();
    if let Ok(entries) = std::fs::read_dir(&sources_dir) {
        for entry in entries.flatten() {
            let path = entry.path();
            if path.is_file() {
                let file_name = path
                    .file_name()
                    .and_then(|s| s.to_str())
                    .unwrap_or("source")
                    .to_string();
                if file_name.starts_with('.') {
                    continue;
                }
                let file_type = path
                    .extension()
                    .and_then(|e| e.to_str())
                    .unwrap_or("raw")
                    .to_string();
                let size_bytes = path.metadata().ok().map(|m| m.len()).unwrap_or(0);
                let tags = SourceTagRegistry::tags_for_file(&tag_catalog, &file_name);
                raw_items.push((path, file_name, file_type, size_bytes, tags));
            }
        }
    }
    raw_items.sort_by_key(|a| a.1.to_lowercase());

    let theater_id_enc = percent_encode_segment(&id);
    let theater_clone = theater_path.clone();
    let files = tokio::task::spawn_blocking(move || {
        let mut out = Vec::with_capacity(raw_items.len());
        for (path, file_name, file_type, size_bytes, tags) in raw_items {
            let document_type = infer_document_type(&file_name, &file_type, &tags);
            let (page_count, has_thumb, ocr_processed) = if file_type.eq_ignore_ascii_case("pdf") {
                get_or_build_pdf_meta(&theater_clone, &path, &file_name, size_bytes)
            } else {
                (None, false, false)
            };
            let thumbnail_url = if has_thumb {
                Some(format!(
                    "/api/theaters/{}/sources/thumbnail/{}",
                    theater_id_enc,
                    percent_encode_segment(&file_name)
                ))
            } else {
                None
            };
            out.push(SourceFileEntry {
                file_name: file_name.clone(),
                relative_path: format!("00_sources/{}", file_name),
                size_bytes,
                file_type,
                tags,
                page_count,
                document_type,
                thumbnail_url,
                ocr_processed,
            });
        }
        out
    })
    .await
    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    Ok(Json(files))
}

#[derive(Deserialize)]
pub struct SourceContentQuery {
    pub file_name: Option<String>,
    pub path: Option<String>,
}

#[derive(Serialize)]
pub struct SourceContentResponse {
    pub file_name: String,
    pub relative_path: String,
    pub file_type: String,
    pub size_bytes: usize,
    pub content: String,
    pub is_binary: bool,
}

async fn get_source_content_handler(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
    Query(query): Query<SourceContentQuery>,
) -> Result<Json<SourceContentResponse>, StatusCode> {
    let theater_path = state.workspaces_root.join(normalize_theater_dir(&id));

    let (file_path, display_name, rel_path) = if let Some(p) = &query.path {
        let clean_rel = p.trim_start_matches('/').trim_start_matches('\\');
        let full = theater_path.join(clean_rel);
        let name = full
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or(clean_rel)
            .to_string();
        (full, name, clean_rel.to_string())
    } else if let Some(name) = &query.file_name {
        let full = theater_path.join("00_sources").join(name);
        (full, name.clone(), format!("00_sources/{}", name))
    } else {
        return Err(StatusCode::BAD_REQUEST);
    };

    if !file_path.exists() || !file_path.is_file() {
        return Err(StatusCode::NOT_FOUND);
    }

    let file_type = file_path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("raw")
        .to_lowercase();
    let size_bytes = file_path.metadata().map(|m| m.len() as usize).unwrap_or(0);

    let is_binary = matches!(
        file_type.as_str(),
        "pdf" | "png" | "jpg" | "jpeg" | "webp" | "bin"
    );

    let content = if is_binary {
        format!(
            "[Fichier binaire {} ({} KB) indexé dans le bac à sable]",
            file_type.to_uppercase(),
            size_bytes / 1024
        )
    } else {
        std::fs::read_to_string(&file_path)
            .unwrap_or_else(|_| "[Impossible de lire le contenu texte du fichier]".to_string())
    };

    Ok(Json(SourceContentResponse {
        file_name: display_name,
        relative_path: rel_path,
        file_type,
        size_bytes,
        content,
        is_binary,
    }))
}

async fn delete_source_file_handler(
    State(state): State<Arc<AppState>>,
    Path((id, file_name)): Path<(String, String)>,
) -> Result<StatusCode, StatusCode> {
    let theater_path = state.workspaces_root.join(normalize_theater_dir(&id));
    let file_path = theater_path.join("00_sources").join(&file_name);

    if !file_path.exists() || !file_path.is_file() {
        return Err(StatusCode::NOT_FOUND);
    }

    std::fs::remove_file(&file_path).map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    let _ = SourceTagRegistry::remove_file_entry(&theater_path, &file_name);
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Serialize)]
pub struct SourceTagsResponse {
    pub tags: Vec<TagDefinition>,
    pub file_tags: HashMap<String, Vec<String>>,
}

#[derive(Deserialize)]
pub struct SetFileTagsRequest {
    pub tags: Vec<String>,
}

#[derive(Serialize)]
pub struct SetFileTagsResponse {
    pub file_name: String,
    pub tags: Vec<String>,
}

async fn list_source_tags_handler(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
) -> Result<Json<SourceTagsResponse>, StatusCode> {
    let theater_path = state.workspaces_root.join(normalize_theater_dir(&id));
    let _ws = TheaterWorkspace::open(&theater_path).map_err(|_| StatusCode::NOT_FOUND)?;
    let catalog = SourceTagRegistry::load(&theater_path);
    Ok(Json(SourceTagsResponse {
        tags: SourceTagRegistry::all_tag_definitions(&catalog),
        file_tags: catalog.file_tags,
    }))
}

async fn upsert_custom_source_tag_handler(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
    Json(payload): Json<TagDefinition>,
) -> Result<Json<SourceTagsResponse>, (StatusCode, String)> {
    let theater_path = state.workspaces_root.join(normalize_theater_dir(&id));
    let _ws = TheaterWorkspace::open(&theater_path)
        .map_err(|_| (StatusCode::NOT_FOUND, "Theater not found".to_string()))?;
    let catalog = SourceTagRegistry::upsert_custom_tag(&theater_path, payload)
        .map_err(|e| (StatusCode::BAD_REQUEST, e.to_string()))?;
    Ok(Json(SourceTagsResponse {
        tags: SourceTagRegistry::all_tag_definitions(&catalog),
        file_tags: catalog.file_tags,
    }))
}

async fn delete_custom_source_tag_handler(
    State(state): State<Arc<AppState>>,
    Path((id, tag_id)): Path<(String, String)>,
) -> Result<Json<SourceTagsResponse>, (StatusCode, String)> {
    let theater_path = state.workspaces_root.join(normalize_theater_dir(&id));
    let _ws = TheaterWorkspace::open(&theater_path)
        .map_err(|_| (StatusCode::NOT_FOUND, "Theater not found".to_string()))?;
    let catalog = SourceTagRegistry::delete_custom_tag(&theater_path, &tag_id)
        .map_err(|e| (StatusCode::BAD_REQUEST, e.to_string()))?;
    Ok(Json(SourceTagsResponse {
        tags: SourceTagRegistry::all_tag_definitions(&catalog),
        file_tags: catalog.file_tags,
    }))
}

async fn update_source_file_tags_handler(
    State(state): State<Arc<AppState>>,
    Path((id, file_name)): Path<(String, String)>,
    Json(payload): Json<SetFileTagsRequest>,
) -> Result<Json<SetFileTagsResponse>, (StatusCode, String)> {
    let theater_path = state.workspaces_root.join(normalize_theater_dir(&id));
    let _ws = TheaterWorkspace::open(&theater_path)
        .map_err(|_| (StatusCode::NOT_FOUND, "Theater not found".to_string()))?;
    let saved = SourceTagRegistry::set_file_tags(&theater_path, &file_name, payload.tags)
        .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;
    Ok(Json(SetFileTagsResponse {
        file_name,
        tags: saved,
    }))
}

async fn delete_wiki_note_handler(
    State(state): State<Arc<AppState>>,
    Path((id, category, slug)): Path<(String, String, String)>,
) -> Result<StatusCode, StatusCode> {
    let theater_path = state.workspaces_root.join(normalize_theater_dir(&id));
    let file_path = theater_path
        .join("01_wiki")
        .join(&category)
        .join(format!("{}.md", slug));

    if !file_path.exists() || !file_path.is_file() {
        return Err(StatusCode::NOT_FOUND);
    }

    std::fs::remove_file(&file_path).map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    Ok(StatusCode::NO_CONTENT)
}

async fn delete_persona_handler(
    State(state): State<Arc<AppState>>,
    Path((id, persona_id)): Path<(String, String)>,
) -> Result<StatusCode, StatusCode> {
    if persona_id.contains("..") || persona_id.contains('/') || persona_id.contains('\\') {
        return Err(StatusCode::BAD_REQUEST);
    }
    let theater_path = state.workspaces_root.join(normalize_theater_dir(&id));
    let p_dir = theater_path.join("03_personae");

    let remove_stem = |stem: &str| -> bool {
        let mut removed = false;
        for ext in [".persona.json", ".persona.md", ".psyche.json"] {
            let candidate = p_dir.join(format!("{}{}", stem, ext));
            if candidate.exists() && std::fs::remove_file(candidate).is_ok() {
                removed = true;
            }
        }
        removed
    };

    let mut deleted = remove_stem(&persona_id);

    if !deleted {
        if let Ok(entries) = std::fs::read_dir(&p_dir) {
            for entry in entries.flatten() {
                let path = entry.path();
                let fname = path.file_name().and_then(|s| s.to_str()).unwrap_or("");
                if !fname.ends_with(".persona.json") {
                    continue;
                }
                if let Ok(raw) = std::fs::read_to_string(&path) {
                    if let Ok(v) = serde_json::from_str::<serde_json::Value>(&raw) {
                        if v.get("id").and_then(|x| x.as_str()) == Some(persona_id.as_str()) {
                            let stem = fname.trim_end_matches(".persona.json");
                            if remove_stem(stem) {
                                deleted = true;
                                break;
                            }
                        }
                    }
                }
            }
        }
    }

    if deleted {
        Ok(StatusCode::NO_CONTENT)
    } else {
        Err(StatusCode::NOT_FOUND)
    }
}

async fn get_source_thumbnail_handler(
    State(state): State<Arc<AppState>>,
    Path((id, file_name)): Path<(String, String)>,
) -> Result<impl IntoResponse, StatusCode> {
    if file_name.contains("..") || file_name.contains('/') || file_name.contains('\\') {
        return Err(StatusCode::BAD_REQUEST);
    }
    let theater_path = state.workspaces_root.join(normalize_theater_dir(&id));
    let source_path = theater_path.join("00_sources").join(&file_name);
    let thumb_dir = theater_path.join("04_index").join("thumbnails");

    let mut target_thumb: Option<PathBuf> = None;
    if let Ok(meta) = std::fs::metadata(&source_path) {
        let exact = thumb_dir.join(format!("{}.{}.jpg", file_name, meta.len()));
        if exact.is_file() {
            target_thumb = Some(exact);
        } else if file_name.to_lowercase().ends_with(".pdf") {
            let (_pc, has_thumb, _ocr) =
                get_or_build_pdf_meta(&theater_path, &source_path, &file_name, meta.len());
            if has_thumb && exact.is_file() {
                target_thumb = Some(exact);
            }
        }
    }

    if target_thumb.is_none() {
        if let Ok(entries) = std::fs::read_dir(&thumb_dir) {
            let prefix = format!("{}.", file_name);
            for entry in entries.flatten() {
                let p = entry.path();
                if p.is_file()
                    && p.file_name()
                        .and_then(|s| s.to_str())
                        .map(|n| n.starts_with(&prefix) && n.ends_with(".jpg"))
                        .unwrap_or(false)
                {
                    target_thumb = Some(p);
                    break;
                }
            }
        }
    }

    let thumb_path = target_thumb.ok_or(StatusCode::NOT_FOUND)?;
    let bytes = std::fs::read(&thumb_path).map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    Ok((
        [
            (header::CONTENT_TYPE, "image/jpeg".to_string()),
            (header::CACHE_CONTROL, "public, max-age=86400".to_string()),
        ],
        bytes,
    ))
}

async fn get_source_raw_file_handler(
    State(state): State<Arc<AppState>>,
    Path((id, file_name)): Path<(String, String)>,
) -> Result<impl IntoResponse, StatusCode> {
    let theater_path = state.workspaces_root.join(normalize_theater_dir(&id));
    let file_path = theater_path.join("00_sources").join(&file_name);

    if !file_path.exists() || !file_path.is_file() {
        return Err(StatusCode::NOT_FOUND);
    }

    let bytes = std::fs::read(&file_path).map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    let mime = mime_guess::from_path(&file_path).first_or_octet_stream();

    Ok((
        [
            (header::CONTENT_TYPE, mime.as_ref().to_string()),
            (
                header::CONTENT_DISPOSITION,
                format!("inline; filename=\"{}\"", file_name),
            ),
        ],
        bytes,
    ))
}

fn presentation_config_path(theater_path: &std::path::Path) -> PathBuf {
    theater_path.join("00_config").join("presentation.json")
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
struct PresentationConfig {
    #[serde(default)]
    hero_background: Option<String>,
}

fn find_hero_cover_file(theater_path: &std::path::Path) -> Option<(PathBuf, &'static str)> {
    let assets_dir = theater_path.join("02_assets");
    for (ext, mime) in [
        ("png", "image/png"),
        ("jpg", "image/jpeg"),
        ("jpeg", "image/jpeg"),
        ("webp", "image/webp"),
        ("svg", "image/svg+xml"),
    ] {
        let p = assets_dir.join(format!("hero_cover.{}", ext));
        if p.exists() {
            return Some((p, mime));
        }
    }
    None
}

fn remove_existing_hero_covers(theater_path: &std::path::Path) {
    let assets_dir = theater_path.join("02_assets");
    for ext in ["png", "jpg", "jpeg", "webp", "svg"] {
        let p = assets_dir.join(format!("hero_cover.{}", ext));
        if p.exists() {
            let _ = std::fs::remove_file(p);
        }
    }
}

fn pick_thematic_background_proposal(system_preset: &str, theater_id: &str) -> (String, String) {
    let combined = format!("{} {}", system_preset, theater_id).to_lowercase();
    let idx = (chrono::Utc::now().timestamp().unsigned_abs() % 3) as usize;
    if combined.contains("ars") || combined.contains("magica") {
        let variants = [
            (
                "linear-gradient(135deg, rgba(16, 20, 26, 0.94) 0%, rgba(30, 58, 138, 0.42) 55%, rgba(212, 175, 55, 0.22) 100%)".to_string(),
                "Bibliothèque Hermétique — Or & Cobalt".to_string(),
            ),
            (
                "linear-gradient(125deg, rgba(11, 12, 16, 0.96) 0%, rgba(88, 28, 135, 0.35) 55%, rgba(245, 158, 11, 0.24) 100%)".to_string(),
                "Tour des Mages — Crépuscule Améthyste".to_string(),
            ),
            (
                "linear-gradient(135deg, rgba(13, 18, 24, 0.96) 0%, rgba(20, 83, 45, 0.32) 55%, rgba(212, 175, 55, 0.25) 100%)".to_string(),
                "Forêt Mythique — Émeraude & Or".to_string(),
            ),
        ];
        return variants[idx].clone();
    } else if combined.contains("shadowrun") {
        let variants = [
            (
                "linear-gradient(135deg, rgba(10, 12, 18, 0.96) 0%, rgba(6, 182, 212, 0.28) 55%, rgba(236, 72, 153, 0.22) 100%)".to_string(),
                "Matrice Néon — Cyan & Magenta".to_string(),
            ),
            (
                "linear-gradient(135deg, rgba(11, 14, 20, 0.96) 0%, rgba(16, 185, 129, 0.26) 55%, rgba(30, 58, 138, 0.35) 100%)".to_string(),
                "Pluie sur Seattle — Vert Matrice".to_string(),
            ),
            (
                "linear-gradient(135deg, rgba(15, 12, 18, 0.96) 0%, rgba(185, 28, 28, 0.28) 55%, rgba(56, 189, 248, 0.22) 100%)".to_string(),
                "Run Nocturne — Pourpre & Chrome".to_string(),
            ),
        ];
        return variants[idx].clone();
    } else if combined.contains("strahd") || combined.contains("dnd") || combined.contains("d&d") {
        let variants = [
            (
                "linear-gradient(135deg, rgba(14, 12, 18, 0.96) 0%, rgba(127, 29, 29, 0.38) 55%, rgba(212, 175, 55, 0.18) 100%)".to_string(),
                "Brumes de Barovie — Sang & Or".to_string(),
            ),
            (
                "linear-gradient(135deg, rgba(12, 15, 22, 0.96) 0%, rgba(51, 65, 85, 0.42) 55%, rgba(139, 92, 246, 0.22) 100%)".to_string(),
                "Citadelle Lunaire — Ardoise & Brume".to_string(),
            ),
            (
                "linear-gradient(135deg, rgba(15, 13, 10, 0.96) 0%, rgba(120, 53, 15, 0.38) 55%, rgba(212, 175, 55, 0.22) 100%)".to_string(),
                "Grimoire Ancien — Ambre & Sépia".to_string(),
            ),
        ];
        return variants[idx].clone();
    }
    (
        "linear-gradient(135deg, rgba(16, 20, 26, 0.95) 0%, rgba(30, 58, 138, 0.36) 60%, rgba(212, 175, 55, 0.20) 100%)".to_string(),
        "Dark Matter — Cobalt & Or".to_string(),
    )
}

fn game_summary_cache_path(theater_path: &std::path::Path) -> PathBuf {
    theater_path.join("00_config").join("game_summary.json")
}

fn compute_sources_fingerprint(theater_path: &std::path::Path) -> String {
    let sources_dir = theater_path.join("00_sources");
    let mut parts: Vec<(String, u64)> = Vec::new();
    if let Ok(entries) = std::fs::read_dir(&sources_dir) {
        for entry in entries.flatten() {
            let path = entry.path();
            if path.is_file() {
                let name = entry.file_name().to_string_lossy().to_string();
                if name.starts_with('.') {
                    continue;
                }
                let size = path.metadata().map(|m| m.len()).unwrap_or(0);
                parts.push((name, size));
            }
        }
    }
    parts.sort_by(|a, b| a.0.cmp(&b.0));
    parts
        .into_iter()
        .map(|(n, s)| format!("{}:{}", n, s))
        .collect::<Vec<_>>()
        .join("|")
}

fn strip_trailing_sources_block(answer: &str) -> String {
    let trimmed = answer.trim();
    for needle in [
        "\n\n(Sources: [",
        "\n(Sources: [",
        " (Sources: [",
        " (Sources:",
    ] {
        if let Some(idx) = trimmed.rfind(needle) {
            if trimmed.ends_with(')') {
                return trimmed[..idx].trim_end().to_string();
            }
        }
    }
    trimmed.to_string()
}

fn detect_theater_system(
    theater_path: &std::path::Path,
    default_system: &str,
    sources_count: usize,
) -> String {
    let sources_dir = theater_path.join("00_sources");
    let mut detected_system = default_system.to_string();
    let mut matched = false;

    if let Ok(entries) = std::fs::read_dir(&sources_dir) {
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().to_lowercase();
            if name.starts_with('.') {
                continue;
            }
            if name.contains("ars magica") || name.contains("arm5") || name.contains("hermes") {
                detected_system = "Ars Magica 5e".to_string();
                matched = true;
            } else if name.contains("shadowrun") || name.contains("sr6") {
                detected_system = "Shadowrun 6e".to_string();
                matched = true;
            } else if name.contains("anastasius") {
                detected_system = "Anastasius".to_string();
                matched = true;
            } else if name.contains("dd5")
                || name.contains("dnd")
                || name.contains("d&d")
                || name.contains("strahd")
                || name.contains("xanathar")
                || name.contains("tasha")
            {
                detected_system = "Donjons & Dragons 5e".to_string();
                matched = true;
            }
        }
    }

    if !matched && sources_count == 0 {
        "En attente de sources documentaires canoniques".to_string()
    } else {
        detected_system
    }
}

async fn get_theater_signals_handler(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
) -> Result<Json<TheaterSignalSheet>, StatusCode> {
    let theater_path = state.workspaces_root.join(normalize_theater_dir(&id));
    let ws = TheaterWorkspace::open(&theater_path).map_err(|_| StatusCode::NOT_FOUND)?;

    let sources_count = std::fs::read_dir(theater_path.join("00_sources"))
        .map(|r| {
            r.flatten()
                .filter(|e| e.path().is_file() && !e.file_name().to_string_lossy().starts_with('.'))
                .count()
        })
        .unwrap_or(0);

    let mut wiki_count = 0;
    if let Ok(cats) = std::fs::read_dir(theater_path.join("01_wiki")) {
        for cat in cats.flatten() {
            if cat.path().is_dir() {
                if let Ok(sub) = std::fs::read_dir(cat.path()) {
                    wiki_count += sub
                        .flatten()
                        .filter(|f| f.path().extension().and_then(|e| e.to_str()) == Some("md"))
                        .count();
                }
            }
        }
    }

    let personae_count = std::fs::read_dir(theater_path.join("03_personae"))
        .map(|r| {
            r.flatten()
                .filter(|e| e.file_name().to_string_lossy().ends_with(".persona.json"))
                .count()
        })
        .unwrap_or(0);

    let tables_count = std::fs::read_dir(theater_path.join("02_machina"))
        .map(|r| r.flatten().count())
        .unwrap_or(0);

    let plays_count = std::fs::read_dir(theater_path.join("05_plays"))
        .map(|r| r.flatten().count())
        .unwrap_or(0);

    let privacy = ws
        .manifest
        .privacy_mode
        .clone()
        .unwrap_or_else(|| "strict_local".to_string());
    let dynamic_rules = detect_theater_system(&theater_path, &ws.manifest.system_id, sources_count);
    let current_fingerprint = compute_sources_fingerprint(&theater_path);

    let cached_summary = std::fs::read_to_string(game_summary_cache_path(&theater_path))
        .ok()
        .and_then(|raw| serde_json::from_str::<CachedGameSummary>(&raw).ok())
        .filter(|c| !c.summary.trim().is_empty());

    let (
        dynamic_summary,
        summary_generated_by_archivist,
        summary_model_used,
        summary_generated_at,
        summary_stale,
    ) = if let Some(cached) = cached_summary {
        let stale = cached.sources_fingerprint != current_fingerprint;
        (
            cached.summary,
            cached.generated_by_archivist,
            cached.model_used,
            Some(cached.generated_at),
            stale,
        )
    } else if sources_count == 0 {
        (
            "Aucune source documentaire n'est encore déposée dans la bibliothèque. Ajoutez vos livres de règles ou de contexte pour que l'Archiviste rédige la présentation du jeu.".to_string(),
            false,
            None,
            None,
            false,
        )
    } else {
        (String::new(), false, None, None, true)
    };

    let hero_background = std::fs::read_to_string(presentation_config_path(&theater_path))
        .ok()
        .and_then(|raw| serde_json::from_str::<PresentationConfig>(&raw).ok())
        .and_then(|p| p.hero_background)
        .filter(|s| !s.trim().is_empty())
        .or_else(|| {
            find_hero_cover_file(&theater_path).map(|_| format!("/api/theaters/{}/hero-image", id))
        });

    Ok(Json(TheaterSignalSheet {
        theater_id: id,
        name: ws.manifest.name,
        system_preset: dynamic_rules,
        privacy_mode: privacy,
        default_language: "fr".to_string(),
        sources_count,
        wiki_count,
        personae_count,
        tables_count,
        plays_count,
        current_season: String::new(),
        aura_or_matrix: String::new(),
        agent_curator_summary: dynamic_summary,
        summary_generated_by_archivist,
        summary_model_used,
        summary_generated_at,
        summary_stale,
        hero_background,
        proposed_hero_background: None,
        proposed_hero_label: None,
    }))
}

async fn generate_theater_summary_handler(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
) -> Result<Json<TheaterSignalSheet>, StatusCode> {
    let theater_path = state.workspaces_root.join(normalize_theater_dir(&id));
    let ws = TheaterWorkspace::open(&theater_path).map_err(|_| StatusCode::NOT_FOUND)?;

    let mut non_dot_sources = Vec::new();
    if let Ok(entries) = std::fs::read_dir(theater_path.join("00_sources")) {
        for entry in entries.flatten() {
            let path = entry.path();
            if path.is_file() {
                let fname = entry.file_name().to_string_lossy().to_string();
                if !fname.starts_with('.') {
                    non_dot_sources.push(fname);
                }
            }
        }
    }

    if non_dot_sources.is_empty() {
        return get_theater_signals_handler(State(state), Path(id)).await;
    }

    let sources_count = non_dot_sources.len();
    let current_fingerprint = compute_sources_fingerprint(&theater_path);
    let detected_system =
        detect_theater_system(&theater_path, &ws.manifest.system_id, sources_count);

    let tag_catalog = SourceTagRegistry::load(&theater_path);
    let has_core_tags = non_dot_sources.iter().any(|fname| {
        SourceTagRegistry::tags_for_file(&tag_catalog, fname)
            .iter()
            .any(|t| t == "rules" || t == "background")
    });
    let initial_required_tags: Option<Vec<String>> = if has_core_tags {
        Some(vec!["rules".to_string(), "background".to_string()])
    } else {
        None
    };

    let system_label = if detected_system == "pending_discovery" {
        String::new()
    } else {
        format!(" (système : {})", detected_system)
    };
    let query = format!(
        "Présente en 3 à 4 phrases fluides et claires en français la campagne et le jeu de rôle « {} »{} en t'appuyant sur les extraits fournis : décris l'univers ou le cadre de jeu, le rôle des personnages et les principes essentiels des règles, sans spoiler de scénario et sans lister les fichiers sources.",
        ws.manifest.name, system_label
    );

    let runtime_override = Some(serde_json::json!({
        "workflow_params": { "top_k_chunks": 6 },
        "guardrails": { "timeout_ms": 90000 }
    }));

    let run_archivist = |req_tags: Option<Vec<String>>| {
        let tid = id.clone();
        let troot = theater_path.clone();
        let q = query.clone();
        let rt_ov = runtime_override.clone();
        async move {
            let req = WorkflowRequest {
                theater_id: tid,
                theater_root: troot,
                workflow_id: "WF-01".to_string(),
                input: serde_json::json!({
                    "query": q,
                    "required_tags": req_tags,
                }),
                dry_run: true,
                role: Role::Player,
                runtime_override: rt_ov,
            };
            OrchestratorEngine::execute(req).await
        }
    };

    let mut exec = run_archivist(initial_required_tags.clone())
        .await
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    let mut verdict: ArchivistVerdict = serde_json::from_value(exec.output.clone())
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    if verdict.documentary_silence && initial_required_tags.is_some() {
        exec = run_archivist(None)
            .await
            .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
        verdict = serde_json::from_value(exec.output.clone())
            .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    }

    let clean_summary = strip_trailing_sources_block(&verdict.answer);
    let lower_summary = clean_summary.to_lowercase();
    let is_silence_reply = lower_summary.contains("silence documentaire")
        || lower_summary.contains("je ne peux pas répondre")
        || lower_summary.contains("aucune information spécifique");
    let is_llm_synthesized = verdict.model_used.is_some()
        && !clean_summary.starts_with("Synthèse directe issue des extraits canoniques")
        && !clean_summary
            .starts_with("Summary synthesized strictly from available canonical sources")
        && !is_silence_reply;
    if !is_llm_synthesized || !verdict.found_facts || clean_summary.is_empty() {
        return Err(StatusCode::SERVICE_UNAVAILABLE);
    }

    let cached = CachedGameSummary {
        summary: clean_summary,
        generated_at: chrono::Utc::now().to_rfc3339(),
        model_used: verdict.model_used,
        sources_fingerprint: current_fingerprint,
        citations: verdict.citations,
        generated_by_archivist: true,
    };
    let cache_path = game_summary_cache_path(&theater_path);
    if let Some(parent) = cache_path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    if let Ok(json_str) = serde_json::to_string_pretty(&cached) {
        let _ = std::fs::write(&cache_path, json_str);
    }

    let mut sheet = get_theater_signals_handler(State(state), Path(id)).await?;
    let (prop_bg, prop_label) =
        pick_thematic_background_proposal(&sheet.0.system_preset, &sheet.0.theater_id);
    sheet.0.proposed_hero_background = Some(prop_bg);
    sheet.0.proposed_hero_label = Some(prop_label);
    Ok(sheet)
}

#[derive(Deserialize)]
struct UpdatePresentationRequest {
    summary: Option<String>,
    hero_background: Option<String>,
    hero_image_data_url: Option<String>,
}

async fn update_theater_presentation_handler(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
    Json(payload): Json<UpdatePresentationRequest>,
) -> Result<Json<serde_json::Value>, (StatusCode, String)> {
    let theater_path = state.workspaces_root.join(normalize_theater_dir(&id));
    if !theater_path.exists() {
        return Err((StatusCode::NOT_FOUND, "Univers introuvable".to_string()));
    }
    let config_dir = theater_path.join("00_config");
    let _ = std::fs::create_dir_all(&config_dir);

    let mut updated_summary: Option<String> = None;
    if let Some(summary_text) = payload.summary {
        let trimmed = summary_text.trim().to_string();
        let cache_path = game_summary_cache_path(&theater_path);
        let existing = std::fs::read_to_string(&cache_path)
            .ok()
            .and_then(|raw| serde_json::from_str::<CachedGameSummary>(&raw).ok());
        let cached = CachedGameSummary {
            summary: trimmed.clone(),
            generated_at: chrono::Utc::now().to_rfc3339(),
            model_used: existing.as_ref().and_then(|e| e.model_used.clone()),
            sources_fingerprint: compute_sources_fingerprint(&theater_path),
            citations: existing.map(|e| e.citations).unwrap_or_default(),
            generated_by_archivist: false,
        };
        if let Ok(json_str) = serde_json::to_string_pretty(&cached) {
            std::fs::write(&cache_path, json_str)
                .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;
        }
        updated_summary = Some(trimmed);
    }

    let pres_path = presentation_config_path(&theater_path);
    let mut pres = std::fs::read_to_string(&pres_path)
        .ok()
        .and_then(|raw| serde_json::from_str::<PresentationConfig>(&raw).ok())
        .unwrap_or_default();

    if let Some(data_url) = payload.hero_image_data_url {
        let trimmed = data_url.trim();
        let Some((header_part, b64_part)) = trimmed.split_once(",") else {
            return Err((
                StatusCode::BAD_REQUEST,
                "Format data URL invalide".to_string(),
            ));
        };
        let ext = if header_part.contains("image/png") {
            "png"
        } else if header_part.contains("image/webp") {
            "webp"
        } else if header_part.contains("image/svg+xml") {
            "svg"
        } else {
            "jpg"
        };
        use base64::Engine as _;
        let bytes = base64::engine::general_purpose::STANDARD
            .decode(b64_part.trim())
            .map_err(|e| (StatusCode::BAD_REQUEST, format!("Base64 invalide: {}", e)))?;
        let assets_dir = theater_path.join("02_assets");
        std::fs::create_dir_all(&assets_dir)
            .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;
        remove_existing_hero_covers(&theater_path);
        std::fs::write(assets_dir.join(format!("hero_cover.{}", ext)), bytes)
            .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;
        pres.hero_background = Some(format!(
            "/api/theaters/{}/hero-image?v={}",
            id,
            chrono::Utc::now().timestamp_millis()
        ));
    } else if let Some(bg) = payload.hero_background {
        let trimmed = bg.trim().to_string();
        if trimmed.is_empty() {
            remove_existing_hero_covers(&theater_path);
            pres.hero_background = None;
        } else {
            if !trimmed.starts_with("/api/theaters/") {
                remove_existing_hero_covers(&theater_path);
            }
            pres.hero_background = Some(trimmed);
        }
    }

    if let Ok(pres_json) = serde_json::to_string_pretty(&pres) {
        let _ = std::fs::write(&pres_path, pres_json);
    }

    Ok(Json(serde_json::json!({
        "summary": updated_summary,
        "hero_background": pres.hero_background,
    })))
}

async fn get_theater_hero_image_handler(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
) -> impl IntoResponse {
    let theater_path = state.workspaces_root.join(normalize_theater_dir(&id));
    if let Some((file_path, mime)) = find_hero_cover_file(&theater_path) {
        if let Ok(bytes) = std::fs::read(&file_path) {
            return (StatusCode::OK, [(header::CONTENT_TYPE, mime)], bytes).into_response();
        }
    }
    StatusCode::NOT_FOUND.into_response()
}

async fn archivist_query_handler(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
    Json(payload): Json<ArchivistQueryRequest>,
) -> Result<Json<ArchivistQueryApiResponse>, StatusCode> {
    let req_started = std::time::Instant::now();
    let theater_dir = normalize_theater_dir(&id);
    let theater_path = state.workspaces_root.join(&theater_dir);

    let uid = payload
        .user_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("default_gm");
    let effective_role = UserStore::open_or_create(&state.workspaces_root)
        .ok()
        .and_then(|us| us.get_theater_role(uid, &theater_dir).ok())
        .unwrap_or(UserRole::Gm);
    let epistemic_role = effective_role.to_epistemic_role();

    let history_store = ArchivistHistoryStore::open_or_create(&theater_path).ok();
    let mut conv_id = payload
        .conversation_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);

    if conv_id.is_none() {
        if let Some(hs) = &history_store {
            if let Ok(created) = hs.create_conversation(uid, &payload.query) {
                conv_id = Some(created.id);
            }
        }
    }

    let max_turns = payload.history_turns.unwrap_or(6).min(10);
    let prior_turns: Vec<serde_json::Value> = match (&history_store, &conv_id) {
        (Some(hs), Some(cid)) => hs
            .recent_turns(cid, max_turns)
            .unwrap_or_default()
            .into_iter()
            .map(|(r, c)| serde_json::json!({ "role": r, "content": c }))
            .collect(),
        _ => Vec::new(),
    };
    let (rolling_summary, active_entities) = match (&history_store, &conv_id) {
        (Some(hs), Some(cid)) => hs.get_conversation_memory(cid).unwrap_or_default(),
        _ => (String::new(), Vec::new()),
    };

    let req = WorkflowRequest {
        theater_id: id,
        theater_root: theater_path.clone(),
        workflow_id: "WF-01".to_string(),
        input: serde_json::json!({
            "query": payload.query,
            "selected_sources": payload.selected_sources,
            "preferred_model": payload.preferred_model,
            "conversation_history": prior_turns,
            "rolling_summary": rolling_summary,
            "active_entities": active_entities,
            "deep_mode": payload.deep_mode,
            "reasoning_mode": payload.reasoning_mode,
        }),
        dry_run: true,
        role: epistemic_role,
        runtime_override: None,
    };

    let exec = OrchestratorEngine::execute(req)
        .await
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    let mut verdict: ArchivistVerdict =
        serde_json::from_value(exec.output).map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    let theater_schema_id = TheaterWorkspace::open(&theater_path)
        .map(|ws| ws.manifest.system_id)
        .unwrap_or_else(|_| "ars_magica_5e".to_string());

    let q_lower = payload.query.to_lowercase();
    let is_list_query = q_lower.starts_with("liste")
        || q_lower.starts_with("cite")
        || q_lower.contains("liste moi")
        || q_lower.contains("liste-moi")
        || q_lower.contains("cite moi")
        || q_lower.contains("cite-moi")
        || q_lower.contains("quels sont")
        || q_lower.contains("quelles sont")
        || q_lower.contains("tous les")
        || q_lower.contains("toutes les");

    let mut attached_entities = if is_list_query {
        Vec::new()
    } else {
        resolve_stored_entities_for_query(&theater_path, &payload.query)
    };
    if attached_entities.is_empty() && !is_list_query {
        for cit in &verdict.citations {
            if let Some(rest) = cit.source_file.strip_prefix("03_personae/") {
                if rest.ends_with(".persona.json") || rest.ends_with(".persona.md") {
                    let stem = rest
                        .trim_end_matches(".persona.json")
                        .trim_end_matches(".persona.md")
                        .replace('_', " ");
                    let resolved = resolve_stored_entities_for_query(&theater_path, &stem);
                    for ent in resolved {
                        if !attached_entities.iter().any(|e| e.name == ent.name) {
                            attached_entities.push(ent);
                        }
                    }
                }
            }
        }
    }
    if attached_entities.is_empty() && !is_list_query && !active_entities.is_empty() {
        let q_words: Vec<String> = q_lower
            .split(|c: char| !c.is_alphanumeric() && c != '\'')
            .filter(|w| !w.is_empty())
            .map(str::to_string)
            .collect();
        let has_pronoun = q_words.iter().any(|w| {
            matches!(
                w.as_str(),
                "sa" | "son"
                    | "ses"
                    | "lui"
                    | "elle"
                    | "il"
                    | "leur"
                    | "leurs"
                    | "eux"
                    | "celui"
                    | "celle"
                    | "his"
                    | "her"
                    | "its"
                    | "their"
                    | "they"
                    | "he"
                    | "she"
                    | "him"
            )
        });
        if has_pronoun || q_words.len() <= 8 {
            let expanded_q = format!("{} {}", payload.query, active_entities.join(" "));
            attached_entities = resolve_stored_entities_for_query(&theater_path, &expanded_q);
        }
    }
    if attached_entities.is_empty() && !is_list_query {
        attached_entities = extract_entities_from_citations(
            &theater_path,
            &verdict.citations,
            payload.selected_sources.as_deref().unwrap_or(&[]),
            &payload.query,
            &theater_schema_id,
        )
        .await;
    }

    if !attached_entities.is_empty() {
        let has_word = |haystack: &str, needle: &str| -> bool {
            haystack
                .split(|c: char| !c.is_alphanumeric())
                .any(|w| w == needle)
        };
        let is_stats_request = q_lower.contains("stat")
            || q_lower.contains("caractéristique")
            || q_lower.contains("caracteristique")
            || has_word(&q_lower, "fiche")
            || has_word(&q_lower, "profil")
            || q_lower.contains("capacit")
            || has_word(&q_lower, "pv")
            || has_word(&q_lower, "ca");
        let ans_lower = verdict.answer.to_lowercase();
        let contradicts_attached = verdict.documentary_silence
            || is_stats_request
            || ans_lower.contains("ne fournissent pas")
            || ans_lower.contains("ne contiennent aucune")
            || ans_lower.contains("aucune information spécifique")
            || ans_lower.contains("non précisé")
            || ans_lower.contains("aucune mention")
            || ans_lower.contains("pas possible de répondre")
            || ans_lower.contains("ne mentionnent pas")
            || ans_lower.contains("ne contient aucune")
            || ans_lower.contains("silence documentaire")
            || ans_lower.contains("il faudrait se référer")
            || ans_lower.contains("aucune donnée");

        if contradicts_attached {
            verdict.documentary_silence = false;
            verdict.found_facts = true;
            let summaries: Vec<String> = attached_entities
                .iter()
                .map(|e| {
                    let sb = e.sheet_data.get("statblock");
                    let ac = sb
                        .and_then(|s| s.get("ac_text"))
                        .and_then(|v| v.as_str())
                        .unwrap_or("");
                    let hp = sb
                        .and_then(|s| s.get("hp_text"))
                        .and_then(|v| v.as_str())
                        .unwrap_or("");
                    let cr = sb
                        .and_then(|s| s.get("challenge"))
                        .and_then(|v| v.as_str())
                        .unwrap_or("");
                    let mut parts = vec![format!("**{}**", e.name)];
                    if let Some(arch) = &e.archetype {
                        if !arch.trim().is_empty() {
                            parts.push(format!("*{}*", arch));
                        }
                    }
                    let mut stats = Vec::new();
                    if !ac.is_empty() {
                        stats.push(format!("CA {}", ac));
                    }
                    if !hp.is_empty() {
                        stats.push(format!("PV {}", hp));
                    }
                    if !cr.is_empty() {
                        stats.push(format!("FP {}", cr));
                    }
                    if stats.is_empty() {
                        parts.join(" — ")
                    } else {
                        format!("{} ({})", parts.join(" — "), stats.join(" • "))
                    }
                })
                .collect();
            verdict.answer = format!(
                "Voici la fiche canonique complète extraite du corpus pour {} :",
                summaries.join(" ; ")
            );
        }
    }

    let elapsed_ms = req_started.elapsed().as_millis() as u64;
    verdict.response_time_ms = Some(elapsed_ms);

    if let (Some(hs), Some(cid)) = (&history_store, &conv_id) {
        let _ = hs.append_message(cid, "user", &payload.query, None, "[]", false, None);
        let cit_json =
            serde_json::to_string(&verdict.citations).unwrap_or_else(|_| "[]".to_string());
        let _ = hs.append_message(
            cid,
            "archivist",
            &verdict.answer,
            verdict.model_used.as_deref(),
            &cit_json,
            verdict.documentary_silence,
            Some(elapsed_ms),
        );

        let mut next_entities: Vec<String> = Vec::new();
        for ent in &attached_entities {
            if !ent.name.trim().is_empty()
                && !next_entities
                    .iter()
                    .any(|x| x.eq_ignore_ascii_case(&ent.name))
            {
                next_entities.push(ent.name.clone());
            }
        }
        for cit in &verdict.citations {
            if let Some(rest) = cit.source_file.strip_prefix("03_personae/") {
                if rest.ends_with(".persona.json") || rest.ends_with(".persona.md") {
                    let stem = rest
                        .trim_end_matches(".persona.json")
                        .trim_end_matches(".persona.md")
                        .replace('_', " ");
                    for stored in resolve_stored_entities_for_query(&theater_path, &stem) {
                        if !next_entities
                            .iter()
                            .any(|x| x.eq_ignore_ascii_case(&stored.name))
                        {
                            next_entities.push(stored.name);
                        }
                    }
                }
            }
        }
        for prev_ent in &active_entities {
            if !next_entities
                .iter()
                .any(|x| x.eq_ignore_ascii_case(prev_ent))
            {
                next_entities.push(prev_ent.clone());
            }
        }
        next_entities.truncate(6);

        let mut next_summary = rolling_summary.clone();
        if let Ok(all_msgs) = hs.list_messages(cid) {
            if all_msgs.len() > 12 {
                let older_end = all_msgs.len().saturating_sub(12);
                let mut lines: Vec<String> = Vec::new();
                if !next_entities.is_empty() {
                    lines.push(format!("Entités évoquées : {}", next_entities.join(", ")));
                }
                for msg in &all_msgs[..older_end] {
                    if msg.role == "user" {
                        let snippet: String = msg
                            .content
                            .split_whitespace()
                            .collect::<Vec<_>>()
                            .join(" ")
                            .chars()
                            .take(120)
                            .collect();
                        if !snippet.is_empty() {
                            lines.push(format!("- Q : {}", snippet));
                        }
                    }
                }
                next_summary = lines.join("\n").chars().take(1200).collect();
            }
        }
        let _ = hs.update_conversation_memory(cid, &next_summary, &next_entities);
    }

    Ok(Json(ArchivistQueryApiResponse {
        verdict,
        conversation_id: conv_id.unwrap_or_default(),
        attached_entities,
    }))
}

async fn get_mysteries_board_handler(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
) -> Result<Json<MysteriesBoard>, StatusCode> {
    let theater_path = state.workspaces_root.join(normalize_theater_dir(&id));
    let board_path = theater_path.join("05_plays/mysteries_board.json");
    let board = MysteriesBoard::load_or_create(&board_path, &id)
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    Ok(Json(board))
}

async fn ingest_debrief_handler(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
    Json(payload): Json<SessionDebrief>,
) -> Result<Json<MysteriesBoard>, StatusCode> {
    let theater_path = state.workspaces_root.join(normalize_theater_dir(&id));
    let board_path = theater_path.join("05_plays/mysteries_board.json");
    let mut board = MysteriesBoard::load_or_create(&board_path, &id)
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    CampaignChronicler::ingest_debrief(&mut board, &payload);
    board
        .save(&board_path)
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    Ok(Json(board))
}

#[derive(Deserialize)]
pub struct ReconcileTablesRequest {
    pub table_name: String,
    pub primary_key_col: String,
    pub old_rows: Vec<HashMap<String, String>>,
    pub new_rows: Vec<HashMap<String, String>>,
    #[serde(default)]
    pub character_dependencies: HashMap<String, Vec<String>>,
}

async fn reconcile_tables_handler(
    Json(payload): Json<ReconcileTablesRequest>,
) -> Json<TableDiffReport> {
    Json(ReconciliationDiffEngine::compute_table_diff(
        &payload.table_name,
        &payload.primary_key_col,
        &payload.old_rows,
        &payload.new_rows,
        &payload.character_dependencies,
    ))
}

// ============================================================================
// MODULE 5 : PERSONA FORGE, PSYCHE, CREATION, ALLIANCES, ARTIFICER & LEDGER
// ============================================================================

#[derive(Deserialize)]
pub struct CreatePersonaRequest {
    pub id: String,
    pub name: String,
    pub system: String,
    pub archetype: Option<String>,
}

async fn list_personae_handler(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
) -> Result<Json<Vec<PersonaState>>, StatusCode> {
    let personae_dir = state
        .workspaces_root
        .join(normalize_theater_dir(&id))
        .join("03_personae");
    let mut list = Vec::new();

    if let Ok(entries) = std::fs::read_dir(personae_dir) {
        for entry in entries.flatten() {
            let path = entry.path();
            let file_name = path.file_name().and_then(|s| s.to_str()).unwrap_or("");
            if file_name.ends_with(".persona.json") {
                if let Ok(content) = std::fs::read_to_string(&path) {
                    if let Ok(persona) = serde_json::from_str::<PersonaState>(&content) {
                        list.push(persona);
                    } else if let Ok(val) = serde_json::from_str::<serde_json::Value>(&content) {
                        let fallback_id = val
                            .get("id")
                            .and_then(|v| v.as_str())
                            .unwrap_or_else(|| file_name.trim_end_matches(".persona.json"))
                            .to_string();
                        let fallback_name = val
                            .get("name")
                            .and_then(|v| v.as_str())
                            .unwrap_or(&fallback_id)
                            .to_string();
                        let fallback_system = val
                            .get("system")
                            .and_then(|v| v.as_str())
                            .unwrap_or("Ars Magica 5e")
                            .to_string();
                        let mut persona =
                            PersonaState::new(&fallback_id, &fallback_name, &fallback_system);
                        persona.archetype = val
                            .get("archetype")
                            .or_else(|| val.get("house"))
                            .and_then(|v| v.as_str())
                            .map(|s| s.to_string());
                        let mut char_map = serde_json::Map::new();
                        if let Some(chars) = val.get("characteristics").and_then(|v| v.as_object())
                        {
                            for (k, v) in chars {
                                if let Some(n) = v.as_i64() {
                                    let fr_key = match k.as_str() {
                                        "Strength" => "Force",
                                        "Stamina" => "Endurance",
                                        "Presence" => "Présence",
                                        "Dexterity" => "Dextérité",
                                        "Quickness" => "Vivacité",
                                        other => other,
                                    };
                                    char_map.insert(fr_key.to_string(), serde_json::json!(n));
                                    persona.attributes.insert(
                                        k.clone(),
                                        dramatis_core::AbilityScore {
                                            name: k.clone(),
                                            value: n,
                                            modifier: None,
                                        },
                                    );
                                }
                            }
                        }
                        let mut tech_map = serde_json::Map::new();
                        let mut form_map = serde_json::Map::new();
                        if let Some(arts) = val.get("arts").and_then(|v| v.as_object()) {
                            for (k, v) in arts {
                                if let Some(n) = v.as_i64() {
                                    if matches!(
                                        k.as_str(),
                                        "Creo" | "Intellego" | "Muto" | "Perdo" | "Rego"
                                    ) {
                                        tech_map.insert(k.clone(), serde_json::json!(n));
                                    } else {
                                        form_map.insert(k.clone(), serde_json::json!(n));
                                    }
                                    persona.attributes.insert(
                                        format!("Art: {}", k),
                                        dramatis_core::AbilityScore {
                                            name: format!("Art: {}", k),
                                            value: n,
                                            modifier: None,
                                        },
                                    );
                                }
                            }
                        }
                        let mut identity_map = serde_json::Map::new();
                        if let Some(h) = val.get("house").and_then(|v| v.as_str()) {
                            identity_map.insert("house".into(), serde_json::json!(h));
                        }
                        if let Some(a) = val.get("age").and_then(|v| v.as_i64()) {
                            identity_map.insert("age".into(), serde_json::json!(a));
                        }
                        if let Some(aa) = val.get("apparent_age").and_then(|v| v.as_i64()) {
                            identity_map.insert("apparent_age".into(), serde_json::json!(aa));
                        }
                        let spells_val = val
                            .get("spells")
                            .cloned()
                            .unwrap_or_else(|| serde_json::json!([]));
                        persona.schema_id = Some("ars_magica_5e".to_string());
                        persona.sheet_data = serde_json::json!({
                            "identity": identity_map,
                            "characteristics": char_map,
                            "techniques": tech_map,
                            "forms": form_map,
                            "abilities": [],
                            "virtues_flaws": [],
                            "spells": spells_val,
                            "traits_reputations": []
                        });
                        persona.health_monitors.push(HealthMonitor {
                            name: "Blessures".to_string(),
                            max_boxes: 12,
                            current_damage: 0,
                            penalty: 0,
                        });
                        list.push(persona);
                    }
                }
            }
        }
    }

    Ok(Json(list))
}

async fn create_persona_handler(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
    Json(payload): Json<CreatePersonaRequest>,
) -> Result<Json<PersonaState>, StatusCode> {
    let personae_dir = state
        .workspaces_root
        .join(normalize_theater_dir(&id))
        .join("03_personae");
    std::fs::create_dir_all(&personae_dir).map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    let mut persona = PersonaState::new(&payload.id, &payload.name, &payload.system);
    persona.archetype = payload.archetype;

    if payload.system.to_lowercase().contains("shadowrun") {
        persona.health_monitors.push(HealthMonitor {
            name: "Physique".to_string(),
            max_boxes: 10,
            current_damage: 0,
            penalty: 0,
        });
        persona.health_monitors.push(HealthMonitor {
            name: "Étourdissant".to_string(),
            max_boxes: 10,
            current_damage: 0,
            penalty: 0,
        });
    } else if payload.system.to_lowercase().contains("d&d")
        || payload.system.to_lowercase().contains("dnd")
    {
        persona.health_monitors.push(HealthMonitor {
            name: "Points de Vie".to_string(),
            max_boxes: 10,
            current_damage: 0,
            penalty: 0,
        });
    } else {
        persona.health_monitors.push(HealthMonitor {
            name: "Blessures".to_string(),
            max_boxes: 12,
            current_damage: 0,
            penalty: 0,
        });
    }

    // 1. Save .persona.json
    let json_content =
        serde_json::to_string_pretty(&persona).map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    std::fs::write(
        personae_dir.join(format!("{}.persona.json", payload.id)),
        json_content,
    )
    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    // 2. Save .persona.md
    let md_content = persona.to_markdown();
    std::fs::write(
        personae_dir.join(format!("{}.persona.md", payload.id)),
        md_content,
    )
    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    // 3. Save .psyche.json (PER-01 Triple Facet Architecture)
    let psyche = PsycheProfile {
        actor_id: payload.id.clone(),
        psychological_matrix: vec!["Déterminé".to_string(), "Prudent".to_string()],
        voice_config: VoiceConfig {
            tts_engine: "kokoro".to_string(),
            voice_id: "fr_m_01".to_string(),
            pitch: 1.0,
            speed: 1.0,
        },
        primary_goals: vec!["Accomplir la mission du groupe".to_string()],
        secret_fears: vec!["Trahison".to_string()],
        negotiation_limits: NegotiationLimits {
            minimum_acceptable_offer: "Part équitable du butin".to_string(),
            walk_away_threshold: "Menace directe contre les alliés".to_string(),
            moral_red_lines: vec!["Ne jamais abandonner un compagnon".to_string()],
        },
        relationship_gauges: HashMap::new(),
    };
    let _ = psyche.save_to_file(&personae_dir.join(format!("{}.psyche.json", payload.id)));

    Ok(Json(persona))
}

#[derive(Deserialize)]
struct UpdatePersonaRequest {
    name: Option<String>,
    theater_system: Option<String>,
    archetype: Option<String>,
    attributes: Option<HashMap<String, dramatis_core::AbilityScore>>,
    health_monitors: Option<Vec<HealthMonitor>>,
    experience_points: Option<i64>,
    karma_or_vis: Option<i64>,
    tags: Option<Vec<String>>,
    schema_id: Option<String>,
    sheet_data: Option<serde_json::Value>,
    markdown: Option<String>,
}

async fn list_sheet_schemas_handler() -> Json<Vec<dramatis_core::SheetSchema>> {
    Json(dramatis_core::all_sheet_schemas())
}

async fn get_theater_sheet_schema_handler(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
) -> Json<dramatis_core::SheetSchema> {
    let theater_dir = state.workspaces_root.join(normalize_theater_dir(&id));
    if let Ok(ws) = TheaterWorkspace::open(&theater_dir) {
        if let Some(exact) = dramatis_core::get_sheet_schema_by_id(&ws.manifest.system_id) {
            return Json(exact);
        }
        return Json(dramatis_core::resolve_schema_for_theater(
            &id,
            &ws.manifest.system_id,
        ));
    }
    let hint = std::fs::read_to_string(theater_dir.join("theater.yaml")).unwrap_or_default();
    Json(dramatis_core::resolve_schema_for_theater(&id, &hint))
}

async fn get_persona_markdown_handler(
    State(state): State<Arc<AppState>>,
    Path((id, persona_id)): Path<(String, String)>,
) -> Result<Json<serde_json::Value>, StatusCode> {
    let md_path = state
        .workspaces_root
        .join(normalize_theater_dir(&id))
        .join("03_personae")
        .join(format!("{}.persona.md", persona_id));
    let markdown = std::fs::read_to_string(&md_path).unwrap_or_default();
    Ok(Json(serde_json::json!({ "markdown": markdown })))
}

async fn update_persona_handler(
    State(state): State<Arc<AppState>>,
    Path((id, persona_id)): Path<(String, String)>,
    Json(payload): Json<UpdatePersonaRequest>,
) -> Result<Json<PersonaState>, StatusCode> {
    let personae_dir = state
        .workspaces_root
        .join(normalize_theater_dir(&id))
        .join("03_personae");
    let json_path = personae_dir.join(format!("{}.persona.json", persona_id));

    let mut persona = if let Ok(content) = std::fs::read_to_string(&json_path) {
        serde_json::from_str::<PersonaState>(&content).unwrap_or_else(|_| {
            PersonaState::new(
                &persona_id,
                payload.name.as_deref().unwrap_or(&persona_id),
                "Ars Magica 5e",
            )
        })
    } else {
        return Err(StatusCode::NOT_FOUND);
    };

    if let Some(name) = payload.name {
        persona.name = name;
    }
    if let Some(theater_system) = payload.theater_system {
        persona.theater_system = theater_system;
    }
    if payload.archetype.is_some() {
        persona.archetype = payload.archetype;
    }
    if let Some(attrs) = payload.attributes {
        persona.attributes = attrs;
    }
    if let Some(monitors) = payload.health_monitors {
        persona.health_monitors = monitors;
    }
    if let Some(xp) = payload.experience_points {
        persona.experience_points = xp;
    }
    if payload.karma_or_vis.is_some() {
        persona.karma_or_vis = payload.karma_or_vis;
    }
    if let Some(tags) = payload.tags {
        persona.tags = tags;
    }
    if payload.schema_id.is_some() {
        persona.schema_id = payload.schema_id;
    }
    if let Some(sd) = payload.sheet_data {
        persona.sheet_data = sd;
    }

    let json_str =
        serde_json::to_string_pretty(&persona).map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    std::fs::write(&json_path, json_str).map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    if let Some(md) = payload.markdown {
        let md_path = personae_dir.join(format!("{}.persona.md", persona_id));
        std::fs::write(&md_path, md).map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    }

    Ok(Json(persona))
}

#[derive(Deserialize)]
struct ScanSourceRequest {
    source_file: String,
}

#[derive(Serialize)]
struct ScannedPersonaHit {
    name: String,
    category: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    page: Option<u32>,
    preview: String,
    excerpt: String,
}

fn classify_ars_magica_category(excerpt: &str) -> &'static str {
    let normalized = excerpt.replace("**", "").replace(['–', '—'], "-");
    let lower = normalized.to_lowercase();
    for line in normalized.lines() {
        let ll = line.trim().to_lowercase();
        if ll.starts_with("characteristics:") {
            if ll.contains("cun ") || ll.contains("cun+") || ll.contains("cun-") {
                return "creature";
            }
            break;
        }
    }
    if (lower.contains("magic might")
        || lower.contains("faerie might")
        || lower.contains("infernal might")
        || lower.contains("divine might")
        || lower.contains("might:"))
        && !lower.contains("arts:")
    {
        return "creature";
    }
    if lower.contains("arts:") || lower.contains("hermetic magus") || lower.contains("the gift") {
        return "magus";
    }
    if lower.contains("confidence score:") || lower.contains("virtues and flaws:") {
        return "companion";
    }
    "grog"
}

fn format_sr_header_title(raw: &str) -> String {
    let collapsed: String = raw.split_whitespace().collect::<Vec<_>>().join(" ");
    let lower = collapsed.to_lowercase();
    let mut chars = lower.chars();
    match chars.next() {
        Some(first) => first.to_uppercase().collect::<String>() + chars.as_str(),
        None => String::new(),
    }
}

fn find_sr_archetype_header_on_page(lines: &[&str], idx: usize) -> Option<String> {
    let parse_header = |line: &str| -> Option<String> {
        let lower = line.to_lowercase();
        if !line.contains("//") || (!lower.contains("archétypes") && !lower.contains("archetypes"))
        {
            return None;
        }
        for part in line.split("//") {
            let trimmed = part.trim();
            let tl = trimmed.to_lowercase();
            if !trimmed.is_empty() && tl != "archétypes" && tl != "archetypes" {
                let formatted = format_sr_header_title(trimmed);
                if formatted.len() >= 3 {
                    return Some(formatted);
                }
            }
        }
        None
    };

    let back_limit = idx.saturating_sub(45);
    for j in (back_limit..=idx).rev() {
        let trimmed = lines[j].trim();
        if j < idx && trimmed.starts_with("[[PAGE ") {
            break;
        }
        if let Some(title) = parse_header(trimmed) {
            return Some(title);
        }
    }
    let fwd_limit = (idx + 140).min(lines.len());
    for line in &lines[idx + 1..fwd_limit] {
        let trimmed = line.trim();
        if trimmed.starts_with("[[PAGE ") {
            break;
        }
        if let Some(title) = parse_header(trimmed) {
            return Some(title);
        }
    }
    None
}

fn page_has_sr_creature_header(lines: &[&str], idx: usize) -> bool {
    let is_creature_hdr = |line: &str| -> bool {
        let lower = line.to_lowercase();
        line.contains("//")
            && (lower.contains("créatures")
                || lower.contains("creatures")
                || lower.contains("critters")
                || lower.contains("bestiaire"))
    };

    let back_limit = idx.saturating_sub(80);
    for j in (back_limit..=idx).rev() {
        let trimmed = lines[j].trim();
        if j < idx && trimmed.starts_with("[[PAGE ") {
            break;
        }
        if is_creature_hdr(trimmed) {
            return true;
        }
    }
    let fwd_limit = (idx + 140).min(lines.len());
    for line in &lines[idx + 1..fwd_limit] {
        let trimmed = line.trim();
        if trimmed.starts_with("[[PAGE ") {
            break;
        }
        if is_creature_hdr(trimmed) {
            return true;
        }
    }
    false
}

fn scan_text_for_character_hits(full_text: &str, system_id: &str) -> Vec<ScannedPersonaHit> {
    let sys = system_id.trim().to_ascii_lowercase();
    let sys_compact = sys.replace(['-', '_'], "");
    let allow_am5 = sys_compact.starts_with("arsmagica") || sys == "generic";
    let allow_dnd = sys_compact.starts_with("dnd5e") || sys == "generic";
    let allow_sr = sys_compact.starts_with("shadowrun") || sys == "generic";

    let lines: Vec<&str> = full_text.lines().collect();
    let mut hits: Vec<ScannedPersonaHit> = Vec::new();
    let mut seen_names: std::collections::HashSet<String> = std::collections::HashSet::new();
    let mut current_page: Option<u32> = None;

    for (idx, line) in lines.iter().enumerate() {
        let trimmed = line.trim();
        if let Some(rest) = trimmed.strip_prefix("[[PAGE ") {
            if let Some(num_str) = rest.strip_suffix("]]") {
                if let Ok(p) = num_str.trim().parse::<u32>() {
                    current_page = Some(p);
                }
            }
            continue;
        }
        let lower = trimmed.to_lowercase();
        let lower_norm = lower.replace(['\u{202f}', '\u{a0}'], " ");

        let next_window = lines[idx..(idx + 10).min(lines.len())]
            .join(" ")
            .to_lowercase();

        let is_am5_anchor = allow_am5
            && (lower.starts_with("characteristics:")
                || lower.starts_with("**characteristics")
                || (lower.contains("int ") && lower.contains("per ") && lower.contains("pre "))
                || (lower.starts_with("arts:") && lower.len() < 120));

        let ac_prefix = lower.starts_with("classe d'armure ")
            || lower.starts_with("classe d’armure ")
            || lower.starts_with("armor class ");
        let has_digit = trimmed.chars().any(|c| c.is_ascii_digit())
            || (ac_prefix
                && trimmed
                    .split_whitespace()
                    .skip(2)
                    .any(|tok| matches!(tok, "IO" | "I0" | "l0" | "lO")));
        let is_dnd_anchor = allow_dnd
            && has_digit
            && ac_prefix
            && lower.len() < 75
            && (next_window.contains("points de vie") || next_window.contains("hit points"));

        let is_sr_contact_anchor = (lower_norm.starts_with("utilisations :")
            || lower_norm.starts_with("utilisations:")
            || lower_norm.starts_with("uses:")
            || ((lower_norm.starts_with("connexion")
                || lower_norm.starts_with("réseau")
                || lower_norm.starts_with("connection"))
                && lower_norm.contains(':')
                && trimmed.chars().any(|c| c.is_ascii_digit())
                && (next_window.contains("loyaut") || next_window.contains("loyalty"))))
            && lower_norm.len() < 160;
        let has_sr_attr_grid = (lower == "con"
            || lower == "bod"
            || lower.starts_with("con agi")
            || lower.starts_with("bod agi"))
            && next_window.contains("agi")
            && (next_window.contains("réa") || next_window.contains("rea"))
            && (next_window.contains("for") || next_window.contains("str"))
            && (next_window.contains("vol") || next_window.contains("wil"))
            && next_window.contains("log")
            && next_window.contains("int")
            && next_window.contains("cha");
        let is_sr_stat_anchor = has_sr_attr_grid
            || ((lower.starts_with("shadow amps") || lower.starts_with("atouts :"))
                && (next_window.contains("agil")
                    || next_window.contains("logi")
                    || next_window.contains("force")
                    || next_window.contains("strength")));
        let is_sr_anchor =
            allow_sr && (is_sr_contact_anchor || is_sr_stat_anchor) && lower.len() < 160;

        if is_am5_anchor || is_dnd_anchor || is_sr_anchor {
            let sr_official_archetype = if allow_sr && is_sr_stat_anchor && !is_sr_contact_anchor {
                find_sr_archetype_header_on_page(&lines, idx)
            } else {
                None
            };
            let is_sr_official_archetype = sr_official_archetype.is_some();
            // Walk backward up to 25 lines to find the closest clean title / character name
            let mut candidate_name = sr_official_archetype.unwrap_or_default();
            let mut subtitle_fallback = String::new();
            let back_start = idx.saturating_sub(25);
            if candidate_name.is_empty() {
                for j in (back_start..idx).rev() {
                    let prev = lines[j]
                        .trim()
                        .trim_start_matches('#')
                        .trim_matches('*')
                        .trim();
                    if prev.is_empty() {
                        continue;
                    }
                    let pl = prev.to_lowercase();

                    if is_dnd_anchor {
                        let starts_upper_alpha = prev
                            .chars()
                            .next()
                            .is_some_and(|c| c.is_alphabetic() && c.is_uppercase());
                        let is_strict_subtitle = (idx - j) <= 3
                            && starts_upper_alpha
                            && !prev.contains(':')
                            && !prev.contains('.')
                            && prev.len() <= 70
                            && (pl.starts_with("bête ")
                                || pl.starts_with("humanoïde")
                                || pl.starts_with("mort-vivant")
                                || pl.starts_with("fiélon")
                                || pl.starts_with("fié/on")
                                || pl.starts_with("fée ")
                                || pl.starts_with("dragon ")
                                || pl.starts_with("créature ")
                                || pl.starts_with("monstruosité")
                                || pl.starts_with("aberration")
                                || pl.starts_with("géant ")
                                || pl.starts_with("élémentaire")
                                || pl.starts_with("plante ")
                                || pl.starts_with("vase ")
                                || pl.starts_with("céleste")
                                || pl.starts_with("tiny ")
                                || pl.starts_with("small ")
                                || pl.starts_with("medium ")
                                || pl.starts_with("large ")
                                || pl.starts_with("huge ")
                                || pl.starts_with("gargantuan "));
                        if subtitle_fallback.is_empty() && is_strict_subtitle {
                            subtitle_fallback = split_outside_parens(prev, ',')
                                .into_iter()
                                .next()
                                .unwrap_or_else(|| prev.to_string())
                                .trim()
                                .replace("Fié/on", "Fiélon");
                        }

                        let hits_prev_statblock = pl == "actions"
                            || pl == "réactions"
                            || pl == "reactions"
                            || pl.starts_with("classe d'armure")
                            || pl.starts_with("classe d’armure")
                            || pl.starts_with("armor class")
                            || pl.starts_with("points de vie")
                            || pl.starts_with("hit points")
                            || pl.starts_with("dangerosité")
                            || pl.starts_with("facteur de puissance")
                            || pl.starts_with("challenge")
                            || pl.starts_with("langues")
                            || pl.starts_with("sens ")
                            || pl.starts_with("immunité")
                            || pl.starts_with("résistance")
                            || pl.starts_with("vulnérabilité")
                            || pl.contains("pour toucher")
                            || pl.contains("to hit");
                        if hits_prev_statblock {
                            break;
                        }
                    }

                    let word_count = prev.split_whitespace().count();
                    let starts_upper = prev
                        .chars()
                        .next()
                        .is_some_and(|c| c.is_alphabetic() && c.is_uppercase());
                    let mostly_letters = prev
                        .chars()
                        .filter(|c| {
                            c.is_alphabetic() || c.is_whitespace() || *c == '-' || *c == '\''
                        })
                        .count()
                        * 10
                        >= prev.chars().count() * 7;
                    if prev.len() >= 3
                        && prev.len() <= 45
                        && word_count <= 5
                        && starts_upper
                        && mostly_letters
                    {
                        let generic_heading = matches!(
                            pl.as_str(),
                            "actions"
                                | "réactions"
                                | "reactions"
                                | "capacités"
                                | "traits"
                                | "combat"
                                | "sorts"
                                | "spells"
                                | "équipement"
                                | "equipment"
                                | "description"
                                | "annexe"
                                | "appendice"
                                | "caractéristiques"
                                | "compétences"
                                | "for"
                                | "dex"
                                | "oex"
                                | "con"
                                | "int"
                                | "sag"
                                | "cha"
                                | "str"
                                | "wis"
                        );
                        let unbalanced_parens = prev.chars().filter(|&c| c == '(').count()
                            != prev.chars().filter(|&c| c == ')').count();
                        let too_many_commas = prev.matches(',').count() >= 2;
                        let skill_with_spec = prev.contains('(') && prev.contains('+');
                        let is_mechanical_header = pl.starts_with("maj ")
                            || pl.starts_with("min ")
                            || (pl.contains("maj ") && pl.contains("min "))
                            || pl.starts_with("vd ")
                            || pl.starts_with("ia ")
                            || pl.starts_with("sd ")
                            || pl.starts_with("atout")
                            || pl.starts_with("action")
                            || pl.starts_with("tableau")
                            || pl.starts_with("exemple")
                            || pl.starts_with("[[page ")
                            || matches!(
                                pl.as_str(),
                                "déplacement"
                                    | "deplacement"
                                    | "initiative"
                                    | "armure"
                                    | "moniteur"
                                    | "moniteurs"
                                    | "attributs"
                                    | "i/di"
                            );
                        let skip = generic_heading
                            || unbalanced_parens
                            || too_many_commas
                            || skill_with_spec
                            || is_mechanical_header
                            || prev.contains(':')
                            || pl.starts_with("characteristics")
                            || pl.starts_with("virtues")
                            || pl.starts_with("flaws")
                            || pl.starts_with("size:")
                            || pl.starts_with("age:")
                            || pl.starts_with("page ")
                            || pl.starts_with("classe d'armure")
                            || pl.starts_with("classe d’armure")
                            || pl.starts_with("points de vie")
                            || pl.starts_with("vitesse")
                            || pl.starts_with("dangerosité")
                            || pl.starts_with("facteur de puissance")
                            || pl.starts_with("challenge")
                            || pl.starts_with("sens")
                            || pl.starts_with("langues")
                            || pl.starts_with("compétence")
                            || pl.starts_with("jet de sauvegarde")
                            || pl.starts_with("jets de sauvegarde")
                            || pl.starts_with("vulnérabilité")
                            || pl.starts_with("résistance")
                            || pl.starts_with("immunité")
                            || pl.starts_with("damage ")
                            || pl.starts_with("condition ")
                            || pl.starts_with("saving throws")
                            || pl.starts_with("skills")
                            || pl.starts_with("senses")
                            || pl.starts_with("languages")
                            || pl.starts_with("durée")
                            || pl.starts_with("portée")
                            || pl.starts_with("composantes")
                            || pl.starts_with("temps d'incantation")
                            || pl.starts_with("armor class")
                            || pl.starts_with("hit points")
                            || pl.starts_with("speed")
                            || pl.starts_with("for ")
                            || pl.starts_with("str ")
                            || pl.starts_with("humanoïde")
                            || pl.starts_with("mort-vivant")
                            || pl.starts_with("créature")
                            || pl.starts_with("bête")
                            || pl.starts_with("fiélon")
                            || pl.starts_with("fié/on")
                            || pl.starts_with("fée")
                            || pl.starts_with("monstruosité")
                            || pl.starts_with("aberration")
                            || pl.starts_with("artificiel")
                            || pl.starts_with("élémentaire")
                            || pl.starts_with("géant")
                            || pl.starts_with("dragon ")
                            || pl.starts_with("medium ")
                            || pl.starts_with("large ")
                            || pl.starts_with("small ")
                            || pl.starts_with("tiny ")
                            || pl.starts_with("huge ")
                            || pl.starts_with("gargantuan ")
                            || prev.ends_with('.')
                            || prev.ends_with(',')
                            || prev.ends_with(';')
                            || prev.ends_with(':')
                            || prev.starts_with('(')
                            || prev.chars().next().is_some_and(|c| c.is_ascii_digit())
                            || prev.chars().all(|c| c.is_numeric() || c.is_whitespace());
                        if !skip {
                            candidate_name = prev.to_string();
                            break;
                        }
                    }
                }
            }
            if candidate_name.is_empty() && is_dnd_anchor && !subtitle_fallback.is_empty() {
                let ac_num = trimmed.split_whitespace().find_map(|w| {
                    w.trim_matches(|c: char| !c.is_ascii_digit())
                        .parse::<i64>()
                        .ok()
                });
                candidate_name = match ac_num {
                    Some(n) => format!("{} (CA {})", subtitle_fallback, n),
                    None => subtitle_fallback,
                };
            }
            if !candidate_name.is_empty() && seen_names.insert(candidate_name.to_lowercase()) {
                let start = idx.saturating_sub(20);
                let end = (idx + 185).min(lines.len());
                let excerpt_full = lines[start..end].join("\n");
                let excerpt: String = excerpt_full.chars().take(14000).collect();
                let excerpt_lower = excerpt.to_lowercase();
                let category = if is_dnd_anchor {
                    "dnd_npc".to_string()
                } else if is_sr_contact_anchor {
                    "contact".to_string()
                } else if is_sr_anchor {
                    let looks_like_grunt = excerpt_lower.contains("professionnalisme")
                        || excerpt_lower.contains("figurant")
                        || excerpt_lower.contains("lieutenant");
                    if is_sr_official_archetype
                        || (!looks_like_grunt
                            && excerpt_lower.contains("style de vie")
                            && excerpt_lower.contains("nuyens"))
                    {
                        "archetype".to_string()
                    } else if page_has_sr_creature_header(&lines, idx)
                        || (!looks_like_grunt
                            && (excerpt_lower.contains("pouvoirs :")
                                || excerpt_lower.contains("pouvoirs\u{202f}:")
                                || excerpt_lower.contains("faiblesses :")
                                || excerpt_lower.contains("faiblesses\u{202f}:")
                                || excerpt_lower.contains("weaknesses:")
                                || excerpt_lower.contains("armure naturelle")
                                || excerpt_lower.contains("dragon ")
                                || excerpt_lower.contains("esprits des")
                                || excerpt_lower.contains("esprit d")))
                    {
                        "creature".to_string()
                    } else {
                        "npc".to_string()
                    }
                } else {
                    classify_ars_magica_category(&excerpt).to_string()
                };
                let preview: String = if is_sr_anchor {
                    let role_label = match category.as_str() {
                        "archetype" => "Archétype PJ SR6",
                        "contact" => "Contact SR6",
                        "creature" => "Créature / Esprit SR6",
                        _ => "PNJ / Antagoniste SR6",
                    };
                    match current_page {
                        Some(p) => format!("p. {} • {}", p, role_label),
                        None => role_label.to_string(),
                    }
                } else {
                    let base: String = trimmed.chars().take(120).collect();
                    match current_page {
                        Some(p) => format!("p. {} • {}", p, base),
                        None => base,
                    }
                };
                hits.push(ScannedPersonaHit {
                    name: candidate_name,
                    category,
                    page: current_page,
                    preview,
                    excerpt,
                });
                if hits.len() >= 120 {
                    break;
                }
            }
        }
    }

    // Fallback: Markdown headings only for non-PDF structured Markdown files when no stat anchor matched
    if hits.is_empty() && !full_text.contains("[[PAGE ") {
        for (idx, line) in lines.iter().enumerate() {
            let trimmed = line.trim();
            if let Some(h) = trimmed
                .strip_prefix("### ")
                .or_else(|| trimmed.strip_prefix("## "))
            {
                let clean = h.trim().trim_matches('*').trim();
                if clean.len() >= 3 && clean.len() <= 60 && seen_names.insert(clean.to_lowercase())
                {
                    let end = (idx + 40).min(lines.len());
                    let excerpt: String = lines[idx..end].join("\n").chars().take(4000).collect();
                    let category = if sys.starts_with("ars_magica") {
                        classify_ars_magica_category(&excerpt).to_string()
                    } else if sys.starts_with("dnd_5e") {
                        "dnd_npc".to_string()
                    } else if sys.starts_with("shadowrun") {
                        "runner".to_string()
                    } else {
                        "entity".to_string()
                    };
                    hits.push(ScannedPersonaHit {
                        name: clean.to_string(),
                        category,
                        page: None,
                        preview: "Section détectée".to_string(),
                        excerpt,
                    });
                    if hits.len() >= 25 {
                        break;
                    }
                }
            }
        }
    }

    hits
}

async fn scan_source_personae_handler(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
    Json(payload): Json<ScanSourceRequest>,
) -> Result<Json<Vec<ScannedPersonaHit>>, (StatusCode, String)> {
    let theater_dir = state.workspaces_root.join(normalize_theater_dir(&id));
    let safe_name = std::path::Path::new(&payload.source_file)
        .file_name()
        .and_then(|s| s.to_str())
        .ok_or((
            StatusCode::BAD_REQUEST,
            "Nom de fichier invalide".to_string(),
        ))?;
    let source_path = theater_dir.join("00_sources").join(safe_name);
    if !source_path.exists() {
        return Err((
            StatusCode::NOT_FOUND,
            format!("Source introuvable : {}", safe_name),
        ));
    }

    let path_clone = source_path.clone();
    let full_text =
        tokio::task::spawn_blocking(move || dramatis_ingest::extract_document_text(&path_clone))
            .await
            .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?
            .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;

    if full_text.trim().is_empty() {
        return Err((
            StatusCode::UNPROCESSABLE_ENTITY,
            format!(
                "« {} » ne contient aucune couche texte extractible (PDF scanné en images sans OCR).",
                safe_name
            ),
        ));
    }

    let theater_system_id = if let Ok(ws) = TheaterWorkspace::open(&theater_dir) {
        dramatis_core::get_sheet_schema_by_id(&ws.manifest.system_id)
            .map(|s| s.system_id)
            .unwrap_or_else(|| {
                dramatis_core::resolve_schema_for_theater(&id, &ws.manifest.system_id).system_id
            })
    } else {
        let hint = std::fs::read_to_string(theater_dir.join("theater.yaml")).unwrap_or_default();
        dramatis_core::resolve_schema_for_theater(&id, &hint).system_id
    };

    Ok(Json(scan_text_for_character_hits(
        &full_text,
        &theater_system_id,
    )))
}

#[derive(Deserialize)]
struct ExtractOnePersonaRequest {
    name: String,
    excerpt: String,
    #[serde(default)]
    schema_id: Option<String>,
    #[serde(default)]
    target_mode: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Default)]
struct ExtractedStructuredPersona {
    #[serde(default)]
    name: String,
    #[serde(default)]
    archetype: String,
    #[serde(default)]
    theater_system: String,
    #[serde(default)]
    bio: String,
    #[serde(default)]
    sheet_data: serde_json::Value,
}

fn parse_signed_i64(token: &str) -> Option<i64> {
    let cleaned = token
        .trim()
        .replace(['–', '—'], "-")
        .trim_matches(|c: char| !c.is_ascii_digit() && c != '-' && c != '+')
        .to_string();
    cleaned.parse::<i64>().ok()
}

fn split_outside_parens(text: &str, sep: char) -> Vec<String> {
    let mut parts = Vec::new();
    let mut cur = String::new();
    let mut depth = 0usize;
    for ch in text.chars() {
        match ch {
            '(' => {
                depth += 1;
                cur.push(ch);
            }
            ')' => {
                depth = depth.saturating_sub(1);
                cur.push(ch);
            }
            c if c == sep && depth == 0 => {
                if !cur.trim().is_empty() {
                    parts.push(cur.trim().to_string());
                }
                cur.clear();
            }
            _ => cur.push(ch),
        }
    }
    if !cur.trim().is_empty() {
        parts.push(cur.trim().to_string());
    }
    parts
}

fn parse_ars_magica_stat_block(name: &str, excerpt: &str) -> Option<ExtractedStructuredPersona> {
    let normalized = excerpt.replace(['–', '—'], "-");
    let mut characteristics = serde_json::Map::new();
    let mut techniques = serde_json::Map::new();
    let mut forms = serde_json::Map::new();
    let mut identity = serde_json::Map::new();
    let mut abilities: Vec<serde_json::Value> = Vec::new();
    let mut virtues_flaws: Vec<serde_json::Value> = Vec::new();
    let mut spells: Vec<serde_json::Value> = Vec::new();
    let mut traits_rep: Vec<serde_json::Value> = Vec::new();
    let mut equipment_note = String::new();

    for house in [
        "Bjornaer",
        "Bonisagus",
        "Criamon",
        "Ex Miscellanea",
        "Flambeau",
        "Guernicus",
        "Jerbiton",
        "Mercere",
        "Merinita",
        "Tremere",
        "Tytalus",
        "Verditius",
    ] {
        if normalized.contains(house) {
            identity.insert("house".into(), serde_json::json!(house));
            break;
        }
    }

    for raw_line in normalized.lines() {
        let plain = raw_line
            .replace("**", "")
            .replace("\\*", "")
            .trim()
            .to_string();
        if plain.is_empty() {
            continue;
        }
        let lower = plain.to_lowercase();

        if lower.starts_with("characteristics:") {
            let rest = &plain["characteristics:".len()..];
            for item in rest.split(',') {
                let mut words = item.split_whitespace();
                if let (Some(k), Some(v)) = (words.next(), words.next()) {
                    if let Some(num) = parse_signed_i64(v) {
                        let mapped = match k {
                            "Int" => Some("Intelligence"),
                            "Per" => Some("Perception"),
                            "Str" => Some("Force"),
                            "Sta" => Some("Endurance"),
                            "Pre" => Some("Présence"),
                            "Com" => Some("Communication"),
                            "Dex" => Some("Dextérité"),
                            "Qik" => Some("Vivacité"),
                            "Cun" => Some("Intelligence"),
                            _ => None,
                        };
                        if let Some(m) = mapped {
                            characteristics.insert(m.into(), serde_json::json!(num));
                        }
                    }
                }
            }
        } else if lower.starts_with("arts:") {
            let rest = &plain["arts:".len()..];
            let unified = rest.replace(';', ",");
            for item in unified.split(',') {
                let mut words = item.split_whitespace();
                if let (Some(k), Some(v)) = (words.next(), words.next()) {
                    if let Some(num) = parse_signed_i64(v) {
                        match k {
                            "Cr" => {
                                techniques.insert("Creo".into(), serde_json::json!(num));
                            }
                            "In" => {
                                techniques.insert("Intellego".into(), serde_json::json!(num));
                            }
                            "Mu" => {
                                techniques.insert("Muto".into(), serde_json::json!(num));
                            }
                            "Pe" => {
                                techniques.insert("Perdo".into(), serde_json::json!(num));
                            }
                            "Re" => {
                                techniques.insert("Rego".into(), serde_json::json!(num));
                            }
                            "An" => {
                                forms.insert("Animal".into(), serde_json::json!(num));
                            }
                            "Aq" => {
                                forms.insert("Aquam".into(), serde_json::json!(num));
                            }
                            "Au" => {
                                forms.insert("Auram".into(), serde_json::json!(num));
                            }
                            "Co" => {
                                forms.insert("Corpus".into(), serde_json::json!(num));
                            }
                            "He" => {
                                forms.insert("Herbam".into(), serde_json::json!(num));
                            }
                            "Ig" => {
                                forms.insert("Ignem".into(), serde_json::json!(num));
                            }
                            "Im" => {
                                forms.insert("Imaginem".into(), serde_json::json!(num));
                            }
                            "Me" => {
                                forms.insert("Mentem".into(), serde_json::json!(num));
                            }
                            "Te" => {
                                forms.insert("Terram".into(), serde_json::json!(num));
                            }
                            "Vi" => {
                                forms.insert("Vim".into(), serde_json::json!(num));
                            }
                            _ => {}
                        }
                    }
                }
            }
        } else if lower.contains("age:") && lower.contains("confidence") {
            let tokens: Vec<&str> = plain.split_whitespace().collect();
            for i in 0..tokens.len() {
                let t = tokens[i].to_lowercase();
                if t == "age:" && i + 1 < tokens.len() {
                    if let Some(age) = parse_signed_i64(tokens[i + 1]) {
                        identity.insert("age".into(), serde_json::json!(age));
                    }
                    if i + 2 < tokens.len() && tokens[i + 2].starts_with('(') {
                        if let Some(app) = parse_signed_i64(tokens[i + 2]) {
                            identity.insert("apparent_age".into(), serde_json::json!(app));
                        }
                    }
                } else if t == "decrepitude:" && i + 1 < tokens.len() {
                    if let Some(dec) = parse_signed_i64(tokens[i + 1]) {
                        identity.insert("decrepitude".into(), serde_json::json!(dec));
                    }
                } else if t == "score:" && i > 0 {
                    let prev = tokens[i - 1].to_lowercase();
                    if prev == "warping" && i + 1 < tokens.len() {
                        if let Some(w) = parse_signed_i64(tokens[i + 1]) {
                            identity.insert("warping".into(), serde_json::json!(w));
                        }
                    } else if prev == "confidence" && i + 1 < tokens.len() {
                        if let Some(c) = parse_signed_i64(tokens[i + 1]) {
                            identity.insert("confidence_score".into(), serde_json::json!(c));
                        }
                        if i + 2 < tokens.len() && tokens[i + 2].starts_with('(') {
                            if let Some(cp) = parse_signed_i64(tokens[i + 2]) {
                                identity.insert("confidence_points".into(), serde_json::json!(cp));
                            }
                        }
                    }
                }
            }
        } else if lower.starts_with("virtues and flaws:") {
            let rest = &plain["virtues and flaws:".len()..];
            for entry in rest.replace(';', ",").split(',') {
                let clean = entry.trim();
                if !clean.is_empty() {
                    virtues_flaws.push(serde_json::json!({
                        "name": clean,
                        "kind": "Vertu / Vice",
                        "cost": "",
                        "notes": ""
                    }));
                }
            }
        } else if lower.starts_with("personality traits:") {
            let rest = plain.split("Reputations:").next().unwrap_or(&plain);
            let after_label = &rest["personality traits:".len()..];
            for entry in after_label.split(',') {
                let clean = entry.trim();
                if clean.is_empty() {
                    continue;
                }
                let mut words: Vec<&str> = clean.split_whitespace().collect();
                if let Some(last) = words.pop() {
                    if let Some(score) = parse_signed_i64(last) {
                        traits_rep.push(serde_json::json!({
                            "name": words.join(" "),
                            "score": score,
                            "kind": "Trait de Personnalité"
                        }));
                    }
                }
            }
        } else if lower.starts_with("abilities:") {
            let rest = &plain["abilities:".len()..];
            for entry in split_outside_parens(rest, ',') {
                let (before_paren, specialty) = match (entry.find('('), entry.rfind(')')) {
                    (Some(s), Some(e)) if e > s => (
                        entry[..s].trim().to_string(),
                        entry[s + 1..e].trim().to_string(),
                    ),
                    _ => (entry.trim().to_string(), String::new()),
                };
                let mut words: Vec<&str> = before_paren.split_whitespace().collect();
                let score = words
                    .last()
                    .and_then(|w| parse_signed_i64(w))
                    .inspect(|_| {
                        words.pop();
                    })
                    .unwrap_or(0);
                let ab_name = words.join(" ");
                if !ab_name.is_empty() {
                    abilities.push(serde_json::json!({
                        "name": ab_name,
                        "specialty": specialty,
                        "score": score,
                        "xp": 0
                    }));
                }
            }
        } else if lower.starts_with("equipment:") {
            equipment_note = plain["equipment:".len()..].trim().to_string();
        } else if raw_line.trim_start().starts_with('*')
            && plain.contains('(')
            && plain.contains("):")
        {
            if let (Some(lp), Some(rp)) = (plain.find('('), plain.find("):")) {
                if lp > 1 && rp > lp {
                    let spell_name = plain[..lp].trim().trim_matches('*').trim().to_string();
                    let tag = plain[lp + 1..rp].trim();
                    let notes = plain[rp + 2..].trim().to_string();
                    let art_code: String = tag
                        .chars()
                        .take_while(|c| c.is_ascii_alphabetic())
                        .collect();
                    let lvl_str: String = tag[art_code.len()..]
                        .chars()
                        .take_while(|c| c.is_ascii_digit())
                        .collect();
                    if art_code.len() == 4 && !lvl_str.is_empty() {
                        spells.push(serde_json::json!({
                            "name": spell_name,
                            "art": art_code,
                            "level": lvl_str.parse::<i64>().unwrap_or(0),
                            "range_duration_target": tag,
                            "mastery": 0,
                            "notes": notes
                        }));
                    }
                }
            }
        }
    }

    if characteristics.is_empty() && techniques.is_empty() && forms.is_empty() {
        return None;
    }

    let category = classify_ars_magica_category(excerpt);
    let default_archetype = match category {
        "creature" => "Créature / Bête",
        "companion" => "Compagnon",
        "grog" => "Grog / Soldat",
        _ => "Mage Hermétique",
    };
    let archetype_str = if category == "magus" {
        identity
            .get("house")
            .and_then(|v| v.as_str())
            .unwrap_or(default_archetype)
            .to_string()
    } else {
        default_archetype.to_string()
    };

    let bio = if equipment_note.is_empty() {
        format!(
            "Fiche Ars Magica 5e extraite pour {} ({}).",
            name, archetype_str
        )
    } else {
        format!("Équipement : {}", equipment_note)
    };
    let (extracted_desc, extracted_bg) = extract_narrative_lore(excerpt, name, false);

    Some(ExtractedStructuredPersona {
        name: name.to_string(),
        archetype: archetype_str,
        theater_system: "Ars Magica 5e".to_string(),
        bio,
        sheet_data: serde_json::json!({
            "persona_category": category,
            "description": extracted_desc,
            "background": extracted_bg,
            "identity": identity,
            "characteristics": characteristics,
            "techniques": techniques,
            "forms": forms,
            "abilities": abilities,
            "virtues_flaws": virtues_flaws,
            "spells": spells,
            "traits_reputations": traits_rep
        }),
    })
}

fn extract_narrative_lore(excerpt: &str, name: &str, stop_at_statblock: bool) -> (String, String) {
    let normalized = excerpt
        .replace("\r\n", "\n")
        .replace("\u{00AD}\n", "")
        .replace('\u{00AD}', "");
    let lines: Vec<&str> = normalized.lines().map(str::trim).collect();
    let name_lower = name.trim().to_lowercase();
    let start_idx = lines
        .iter()
        .position(|l| {
            let clean = l.replace("**", "").trim().to_lowercase();
            !name_lower.is_empty() && (clean == name_lower || clean.contains(&name_lower))
        })
        .unwrap_or(0);

    let mut paragraphs: Vec<String> = Vec::new();
    let mut current = String::new();
    let mut in_statblock = false;
    let mut in_stat_continuation = false;
    let mut in_actions = false;
    let mut actions_has_entry = false;
    let mut saw_blank_after_action = false;

    for &raw in lines.iter().skip((start_idx + 1).min(lines.len())) {
        let plain = raw.replace("**", "").trim().to_string();
        if plain.is_empty() {
            if !current.is_empty() {
                paragraphs.push(std::mem::take(&mut current));
            }
            in_stat_continuation = false;
            if in_actions && actions_has_entry {
                saw_blank_after_action = true;
            }
            continue;
        }

        let lower = plain.to_lowercase();
        let is_all_caps_heading = plain.len() >= 3
            && plain.len() <= 50
            && plain.chars().any(|c| c.is_alphabetic())
            && !plain.chars().any(|c| c.is_lowercase())
            && !matches!(
                lower.as_str(),
                "actions"
                    | "réactions"
                    | "reactions"
                    | "traits"
                    | "for"
                    | "dex"
                    | "oex"
                    | "con"
                    | "int"
                    | "sag"
                    | "wis"
                    | "cha"
            )
            && !is_standalone_ability_fragment(&plain);

        // Stop if a new section/spell/creature heading appears after the current entity's prose or statblock started.
        if is_all_caps_heading && (in_statblock || !paragraphs.is_empty()) {
            break;
        }
        if (lower.starts_with("durée d'incantation") || lower.starts_with("casting time"))
            && (in_statblock || !paragraphs.is_empty())
        {
            break;
        }

        let is_dnd_stat_line = lower.starts_with("classe d'armure")
            || lower.starts_with("classe d’armure")
            || lower.starts_with("armor class")
            || lower.starts_with("points de vie")
            || lower.starts_with("hit points")
            || lower.starts_with("vitesse")
            || lower.starts_with("speed")
            || lower.starts_with("immunités")
            || lower.starts_with("immunité")
            || lower.starts_with("résistances")
            || lower.starts_with("résistance")
            || lower.starts_with("vulnérabilités")
            || lower.starts_with("vulnérabilité")
            || lower.starts_with("jets de sauvegarde")
            || lower.starts_with("saving throws")
            || lower.starts_with("compétences")
            || lower.starts_with("compétence")
            || lower.starts_with("skills")
            || lower.starts_with("sens ")
            || lower.starts_with("senses")
            || lower.starts_with("langues")
            || lower.starts_with("languages")
            || lower.starts_with("dangerosité")
            || lower.starts_with("facteur de puissance")
            || lower.starts_with("challenge")
            || is_standalone_ability_fragment(&plain);

        if is_dnd_stat_line {
            if stop_at_statblock
                && in_statblock
                && (lower.starts_with("classe d'armure")
                    || lower.starts_with("classe d’armure")
                    || lower.starts_with("armor class"))
            {
                break;
            }
            in_statblock = true;
            in_stat_continuation = true;
            in_actions = false;
            if !current.is_empty() {
                paragraphs.push(std::mem::take(&mut current));
            }
            continue;
        }

        if in_stat_continuation {
            continue;
        }

        if lower == "actions"
            || lower == "réactions"
            || lower == "reactions"
            || lower.starts_with("actions légendaires")
        {
            in_statblock = true;
            in_actions = true;
            actions_has_entry = false;
            saw_blank_after_action = false;
            if !current.is_empty() {
                paragraphs.push(std::mem::take(&mut current));
            }
            continue;
        }

        if in_actions {
            let resumes_prose = actions_has_entry
                && saw_blank_after_action
                && plain.chars().next().is_some_and(|c| c.is_lowercase())
                && !lower.contains("pour toucher")
                && !lower.contains("to hit");
            let resumes_upper_prose = actions_has_entry
                && saw_blank_after_action
                && split_statblock_entry(&plain).is_none()
                && plain.split_whitespace().count() >= 6
                && !lower.contains("pour toucher");
            if resumes_prose || resumes_upper_prose {
                in_actions = false;
                in_statblock = false;
            } else {
                actions_has_entry = true;
                saw_blank_after_action = false;
                continue;
            }
        }

        // Skip Ars Magica technical lines & D&D spell header lines.
        let is_am5_tech = lower.starts_with("characteristics:")
            || lower.starts_with("size:")
            || lower.starts_with("age:")
            || lower.starts_with("confidence score:")
            || lower.starts_with("warping score:")
            || lower.starts_with("decrepitude:")
            || lower.starts_with("virtues and flaws:")
            || lower.starts_with("virtues:")
            || lower.starts_with("flaws:")
            || lower.starts_with("personality traits:")
            || lower.starts_with("reputations:")
            || lower.starts_with("arts:")
            || lower.starts_with("abilities:")
            || lower.starts_with("equipment:")
            || lower.starts_with("spells:")
            || (raw.trim_start().starts_with('*') && plain.contains('(') && plain.contains("):"))
            || lower.starts_with("durée d'incantation")
            || lower.starts_with("portée :")
            || lower.starts_with("portée:")
            || lower.starts_with("composantes")
            || lower.starts_with("durée :")
            || lower.starts_with("durée:")
            || lower == "de";

        let is_strict_subtitle = plain.len() <= 70
            && !plain.contains('.')
            && (lower.starts_with("bête ")
                || lower.starts_with("humanoïde")
                || lower.starts_with("mort-vivant")
                || lower.starts_with("fiélon")
                || lower.starts_with("fée ")
                || lower.starts_with("dragon ")
                || lower.starts_with("créature ")
                || lower.starts_with("monstruosité")
                || lower.starts_with("aberration")
                || lower.starts_with("géant ")
                || lower.starts_with("élémentaire")
                || lower.starts_with("plante ")
                || lower.starts_with("vase ")
                || lower.starts_with("céleste"));

        if is_am5_tech || is_strict_subtitle {
            continue;
        }

        if in_statblock && split_statblock_entry(&plain).is_some() {
            // Trait entry inside statblock -> skip for narrative lore
            continue;
        }
        if in_statblock
            && plain.len() < 45
            && (plain.contains("pour toucher")
                || plain.contains("dégâts")
                || plain.contains("Perception passive"))
        {
            continue;
        }

        if current.is_empty() {
            if let Some(prev) = paragraphs.last_mut() {
                let prev_incomplete =
                    !prev.ends_with('.') && !prev.ends_with('!') && !prev.ends_with('?');
                let continues_sentence = plain
                    .chars()
                    .next()
                    .is_some_and(|c| c.is_lowercase() || c.is_ascii_digit());
                if prev_incomplete && continues_sentence {
                    prev.push(' ');
                    prev.push_str(&plain);
                    continue;
                }
            }
            current = plain;
        } else if current.ends_with('-') {
            current.pop();
            current.push_str(&plain);
        } else {
            current.push(' ');
            current.push_str(&plain);
        }
    }

    if !current.is_empty() {
        paragraphs.push(current);
    }

    let clean_paras: Vec<String> = paragraphs
        .into_iter()
        .map(|p| p.split_whitespace().collect::<Vec<_>>().join(" "))
        .filter(|p| p.len() >= 45 && !p.to_lowercase().contains("pour toucher"))
        .collect();

    let truncate_clean = |text: &str, max_chars: usize| -> String {
        let chars: Vec<char> = text.chars().collect();
        if chars.len() <= max_chars {
            return text.to_string();
        }
        let slice: String = chars[..max_chars].iter().collect();
        if let Some(dot) = slice.rfind('.') {
            if dot >= max_chars / 2 {
                return slice[..=dot].trim().to_string();
            }
        }
        if let Some(sp) = slice.rfind(' ') {
            return format!("{}…", slice[..sp].trim());
        }
        slice
    };

    let description = clean_paras
        .first()
        .map(|s| truncate_clean(s, 750))
        .unwrap_or_default();
    let background = if clean_paras.len() > 1 {
        truncate_clean(&clean_paras[1..].join("\n\n"), 1000)
    } else {
        String::new()
    };

    (description, background)
}

fn normalize_ocr_digits(token: &str) -> String {
    token
        .chars()
        .map(|c| match c {
            'O' | 'o' => '0',
            'l' | 'I' => '1',
            '•' | '·' | '–' | '—' => '-',
            other => other,
        })
        .collect()
}

fn extract_dnd_ability_pairs(text: &str) -> Vec<i64> {
    let mut scores = Vec::new();
    let chars: Vec<char> = text.chars().collect();
    let len = chars.len();
    let mut i = 0;

    while i < len {
        if chars[i] == '(' {
            let mut j = i + 1;
            while j < len && chars[j] != ')' && j - i <= 10 {
                j += 1;
            }
            if j < len && chars[j] == ')' {
                let inner_raw: String = chars[i + 1..j].iter().collect();
                let inner_compact: String = inner_raw.split_whitespace().collect();
                let inner_norm = normalize_ocr_digits(&inner_compact);
                let is_mod = (inner_norm.starts_with('+') || inner_norm.starts_with('-'))
                    && inner_norm[1..]
                        .parse::<i64>()
                        .map(|m| (-5..=12).contains(&m))
                        .unwrap_or(false);

                if is_mod {
                    // Look backward just before '(' for the ability score (1..=30).
                    let mut k = i;
                    while k > 0 && chars[k - 1].is_whitespace() {
                        k -= 1;
                    }
                    let end_num = k;
                    while k > 0 && (chars[k - 1].is_ascii_alphanumeric()) {
                        k -= 1;
                    }
                    if end_num > k {
                        let score_raw: String = chars[k..end_num].iter().collect();
                        let score_norm = normalize_ocr_digits(&score_raw);
                        if let Ok(score) = score_norm.parse::<i64>() {
                            if (1..=30).contains(&score) {
                                scores.push(score);
                                if scores.len() >= 6 {
                                    break;
                                }
                            }
                        }
                    }
                }
            }
        }
        i += 1;
    }

    scores
}

fn is_dnd_size_type_line(line: &str) -> bool {
    let lower = line.to_lowercase();
    [
        "taille",
        "créature",
        "bête",
        "humanoïde",
        "mort-vivant",
        "fiélon",
        "céleste",
        "fée",
        "élémentaire",
        "plante",
        "vase",
        "géant",
        "dragon",
        "monstruosité",
        "aberration",
        "artificiel",
        "tiny",
        "small",
        "medium",
        "large",
        "huge",
        "gargantuan",
        "beast",
        "humanoid",
        "undead",
        "fiend",
        "construct",
        "monstrosity",
    ]
    .iter()
    .any(|kw| lower.contains(kw))
}

fn is_strict_dnd_subtitle(line: &str) -> bool {
    let plain = line.replace("**", "").trim().to_string();
    if plain.is_empty() || plain.len() > 70 || plain.contains(':') || plain.contains('.') {
        return false;
    }
    let starts_upper = plain
        .chars()
        .next()
        .is_some_and(|c| c.is_alphabetic() && c.is_uppercase());
    if !starts_upper {
        return false;
    }
    let lower = plain.to_lowercase();
    [
        "bête ",
        "humanoïde",
        "mort-vivant",
        "fiélon",
        "fié/on",
        "fée ",
        "dragon ",
        "créature ",
        "monstruosité",
        "aberration",
        "géant ",
        "élémentaire",
        "plante ",
        "vase ",
        "céleste",
        "tiny ",
        "small ",
        "medium ",
        "large ",
        "huge ",
        "gargantuan ",
    ]
    .iter()
    .any(|p| lower.starts_with(p))
}

fn split_statblock_entry(text: &str) -> Option<(String, String)> {
    let trimmed = text.trim();
    let dot_pos = trimmed.find('.')?;
    if !(2..=55).contains(&dot_pos) {
        return None;
    }
    let title = trimmed[..dot_pos].trim().trim_matches('*').trim();
    let desc = trimmed[dot_pos + 1..].trim();
    if title.is_empty() || desc.is_empty() {
        return None;
    }
    let first_ch = title.chars().next()?;
    if !first_ch.is_uppercase() {
        return None;
    }
    if title.contains(':') || title.split_whitespace().count() > 7 {
        return None;
    }
    Some((title.to_string(), desc.to_string()))
}

fn strip_dnd_label_prefix(plain: &str, prefixes: &[&str]) -> Option<String> {
    let lower = plain.to_lowercase();
    for pref in prefixes {
        if lower.starts_with(pref) {
            let rest = plain[pref.len()..]
                .trim_start_matches([':', ' ', '-', '—', '–'])
                .trim();
            return Some(rest.to_string());
        }
    }
    None
}

fn is_standalone_ability_fragment(line: &str) -> bool {
    let compact = line.trim().to_uppercase();
    if matches!(
        compact.as_str(),
        "FOR" | "STR" | "DEX" | "OEX" | "CON" | "INT" | "SAG" | "WIS" | "CHA"
    ) {
        return true;
    }
    extract_dnd_ability_pairs(line).len() == 1 && line.split_whitespace().count() <= 4
}

fn parse_dnd_5e_stat_block(
    name: &str,
    excerpt: &str,
    schema_id: &str,
) -> Option<ExtractedStructuredPersona> {
    let raw_lines: Vec<&str> = excerpt.lines().map(str::trim).collect();
    let name_lower = name.trim().to_lowercase();
    let start_idx = raw_lines
        .iter()
        .position(|l| {
            let clean = l.replace("**", "").trim().to_lowercase();
            !name_lower.is_empty() && (clean == name_lower || clean.contains(&name_lower))
        })
        .unwrap_or(0);

    let scoped = &raw_lines[start_idx..];

    // Anchor on the first Classe d'armure / Armor Class line inside the scoped window.
    let ac_rel_idx = scoped.iter().position(|l| {
        let lower = l.replace("**", "").to_lowercase();
        lower.starts_with("classe d'armure")
            || lower.starts_with("classe d’armure")
            || lower.starts_with("armor class")
    })?;

    // Check lines before AC for creature size/type/alignment.
    let mut size_type_alignment = String::new();
    for back in (0..ac_rel_idx).rev() {
        let cand = scoped[back].replace("**", "").trim().to_string();
        if cand.is_empty() {
            continue;
        }
        if is_dnd_size_type_line(&cand) {
            size_type_alignment = cand;
        }
        break;
    }

    // Truncate block if another creature statblock starts later.
    let mut end_rel_idx = scoped.len();
    for (i, line) in scoped.iter().enumerate().skip(ac_rel_idx + 1) {
        let plain = line.replace("**", "");
        let lower = plain.to_lowercase();
        let looks_like_new_subtitle = i > ac_rel_idx + 6 && is_strict_dnd_subtitle(&plain);
        if lower.starts_with("classe d'armure")
            || lower.starts_with("classe d’armure")
            || lower.starts_with("armor class")
            || lower.starts_with("durée d'incantation")
            || lower.starts_with("casting time")
            || looks_like_new_subtitle
        {
            end_rel_idx = i;
            break;
        }
    }

    let block_lines = &scoped[ac_rel_idx..end_rel_idx];
    let block_text = block_lines.join("\n");

    let mut identity = serde_json::Map::new();
    let mut characteristics = serde_json::Map::new();
    let mut ac_text = String::new();
    let mut hp_text = String::new();
    let mut speed_text = String::new();
    let mut saving_throws = String::new();
    let mut skills = String::new();
    let mut damage_vulnerabilities = String::new();
    let mut damage_resistances = String::new();
    let mut damage_immunities = String::new();
    let mut condition_immunities = String::new();
    let mut senses = String::new();
    let mut languages = String::new();
    let mut challenge = String::new();

    #[derive(Clone, Copy, PartialEq, Eq)]
    enum SecField {
        None,
        Saves,
        Skills,
        DmgVuln,
        DmgRes,
        DmgImm,
        CondImm,
        Senses,
        Languages,
        Challenge,
    }

    #[derive(Clone, Copy, PartialEq, Eq)]
    enum Section {
        Header,
        Traits,
        Actions,
        Reactions,
        Legendary,
    }

    let mut section = Section::Header;
    let mut active_sec = SecField::None;
    let mut traits: Vec<serde_json::Value> = Vec::new();
    let mut actions: Vec<serde_json::Value> = Vec::new();
    let mut reactions: Vec<serde_json::Value> = Vec::new();
    let mut legendary_actions: Vec<serde_json::Value> = Vec::new();
    let mut current_entry: Option<(String, String)> = None;
    let mut ability_chunk = String::new();
    let mut saw_speed = false;
    let mut saw_empty_in_actions = false;

    let flush_entry = |sec: Section,
                       cur: &mut Option<(String, String)>,
                       traits_v: &mut Vec<serde_json::Value>,
                       actions_v: &mut Vec<serde_json::Value>,
                       reactions_v: &mut Vec<serde_json::Value>,
                       legendary_v: &mut Vec<serde_json::Value>| {
        if let Some((title, desc)) = cur.take() {
            let item = serde_json::json!({
                "name": title,
                "description": desc.trim()
            });
            match sec {
                Section::Actions => actions_v.push(item),
                Section::Reactions => reactions_v.push(item),
                Section::Legendary => legendary_v.push(item),
                Section::Traits | Section::Header => traits_v.push(item),
            }
        }
    };

    for raw in block_lines {
        let plain = raw.replace("**", "").trim().to_string();
        if plain.is_empty() {
            active_sec = SecField::None;
            if section == Section::Actions && current_entry.is_some() {
                saw_empty_in_actions = true;
            }
            if matches!(
                section,
                Section::Traits | Section::Actions | Section::Reactions | Section::Legendary
            ) {
                flush_entry(
                    section,
                    &mut current_entry,
                    &mut traits,
                    &mut actions,
                    &mut reactions,
                    &mut legendary_actions,
                );
            }
            continue;
        }

        let lower = plain.to_lowercase();

        if lower == "actions" {
            flush_entry(
                section,
                &mut current_entry,
                &mut traits,
                &mut actions,
                &mut reactions,
                &mut legendary_actions,
            );
            section = Section::Actions;
            active_sec = SecField::None;
            saw_empty_in_actions = false;
            continue;
        }
        if lower == "réactions" || lower == "reactions" {
            flush_entry(
                section,
                &mut current_entry,
                &mut traits,
                &mut actions,
                &mut reactions,
                &mut legendary_actions,
            );
            section = Section::Reactions;
            active_sec = SecField::None;
            continue;
        }
        if lower.starts_with("actions légendaires") || lower.starts_with("legendary actions") {
            flush_entry(
                section,
                &mut current_entry,
                &mut traits,
                &mut actions,
                &mut reactions,
                &mut legendary_actions,
            );
            section = Section::Legendary;
            active_sec = SecField::None;
            continue;
        }

        if section == Section::Header {
            if let Some(val) = strip_dnd_label_prefix(
                &plain,
                &["classe d'armure", "classe d’armure", "armor class"],
            ) {
                let first_tok = val.split_whitespace().next().unwrap_or("");
                let cleaned_ac = if matches!(first_tok, "IO" | "I0" | "l0" | "lO") {
                    val.replacen(first_tok, "10", 1)
                } else {
                    val.clone()
                };
                ac_text = cleaned_ac.clone();
                if let Some(num) = normalize_ocr_digits(&cleaned_ac)
                    .split_whitespace()
                    .find_map(|w| {
                        w.trim_matches(|c: char| !c.is_ascii_digit())
                            .parse::<i64>()
                            .ok()
                    })
                {
                    identity.insert("armor_class".into(), serde_json::json!(num));
                }
                active_sec = SecField::None;
                continue;
            }
            if let Some(val) = strip_dnd_label_prefix(&plain, &["points de vie", "hit points"]) {
                hp_text = val.clone();
                if let (Some(lp), Some(rp)) = (val.find('('), val.find(')')) {
                    if rp > lp {
                        identity
                            .insert("hit_dice".into(), serde_json::json!(val[lp + 1..rp].trim()));
                    }
                }
                active_sec = SecField::None;
                continue;
            }
            if let Some(val) = strip_dnd_label_prefix(&plain, &["vitesse", "speed"]) {
                speed_text = val.clone();
                identity.insert("speed".into(), serde_json::json!(val));
                saw_speed = true;
                active_sec = SecField::None;
                continue;
            }
            if let Some(val) =
                strip_dnd_label_prefix(&plain, &["jets de sauvegarde", "saving throws"])
            {
                saving_throws = val;
                active_sec = SecField::Saves;
                continue;
            }
            if let Some(val) =
                strip_dnd_label_prefix(&plain, &["compétences", "compétence", "skills"])
            {
                skills = val;
                active_sec = SecField::Skills;
                continue;
            }
            if let Some(val) = strip_dnd_label_prefix(
                &plain,
                &[
                    "vulnérabilités aux dégâts",
                    "vulnérabilités contre les dégâts",
                    "vulnérabilité aux dégâts",
                    "damage vulnerabilities",
                ],
            ) {
                damage_vulnerabilities = val;
                active_sec = SecField::DmgVuln;
                continue;
            }
            if let Some(val) = strip_dnd_label_prefix(
                &plain,
                &[
                    "résistances aux dégâts",
                    "résistances contre les dégâts",
                    "résistance aux dégâts",
                    "damage resistances",
                ],
            ) {
                damage_resistances = val;
                active_sec = SecField::DmgRes;
                continue;
            }
            if let Some(val) = strip_dnd_label_prefix(
                &plain,
                &[
                    "immunités aux dégâts",
                    "immunités contre les dégâts",
                    "immunité aux dégâts",
                    "damage immunities",
                ],
            ) {
                damage_immunities = val;
                active_sec = SecField::DmgImm;
                continue;
            }
            if let Some(val) = strip_dnd_label_prefix(
                &plain,
                &[
                    "immunités aux états",
                    "immunités contre les états",
                    "immunité aux états",
                    "condition immunities",
                ],
            ) {
                condition_immunities = val;
                active_sec = SecField::CondImm;
                continue;
            }
            if let Some(val) = strip_dnd_label_prefix(&plain, &["sens", "senses"]) {
                senses = val;
                active_sec = SecField::Senses;
                continue;
            }
            if let Some(val) = strip_dnd_label_prefix(&plain, &["langues", "langue", "languages"]) {
                languages = if val.is_empty() || val == "-" || val == "—" {
                    "—".to_string()
                } else {
                    val
                };
                active_sec = SecField::Languages;
                continue;
            }
            if let Some(val) = strip_dnd_label_prefix(
                &plain,
                &["facteur de puissance", "dangerosité", "challenge"],
            ) {
                challenge = val;
                active_sec = SecField::Challenge;
                continue;
            }

            if saw_speed && is_standalone_ability_fragment(&plain) {
                ability_chunk.push(' ');
                ability_chunk.push_str(&plain);
                continue;
            }

            if active_sec != SecField::None {
                let target = match active_sec {
                    SecField::Saves => &mut saving_throws,
                    SecField::Skills => &mut skills,
                    SecField::DmgVuln => &mut damage_vulnerabilities,
                    SecField::DmgRes => &mut damage_resistances,
                    SecField::DmgImm => &mut damage_immunities,
                    SecField::CondImm => &mut condition_immunities,
                    SecField::Senses => &mut senses,
                    SecField::Languages => &mut languages,
                    SecField::Challenge => &mut challenge,
                    SecField::None => unreachable!(),
                };
                if split_statblock_entry(&plain).is_none() {
                    if !target.is_empty() {
                        target.push(' ');
                    }
                    target.push_str(&plain);
                    continue;
                }
            }

            if let Some((t_name, t_desc)) = split_statblock_entry(&plain) {
                section = Section::Traits;
                active_sec = SecField::None;
                current_entry = Some((t_name, t_desc));
                continue;
            }

            if saw_speed {
                ability_chunk.push(' ');
                ability_chunk.push_str(&plain);
            }
        } else {
            // Stop Actions/Reactions/Legendary if a standalone uppercase section heading appears.
            let is_new_all_caps_section = plain.len() >= 4
                && plain.len() <= 55
                && plain.chars().any(|c| c.is_alphabetic())
                && !plain.chars().any(|c| c.is_lowercase());
            if is_new_all_caps_section {
                flush_entry(
                    section,
                    &mut current_entry,
                    &mut traits,
                    &mut actions,
                    &mut reactions,
                    &mut legendary_actions,
                );
                break;
            }

            // Stop Actions if prose paragraph clearly outside statblock appears (e.g. spell description).
            if section == Section::Actions && saw_empty_in_actions {
                if let Some(first_c) = plain.chars().next() {
                    if first_c.is_lowercase() {
                        flush_entry(
                            section,
                            &mut current_entry,
                            &mut traits,
                            &mut actions,
                            &mut reactions,
                            &mut legendary_actions,
                        );
                        break;
                    }
                }
            }

            if let Some((e_name, e_desc)) = split_statblock_entry(&plain) {
                flush_entry(
                    section,
                    &mut current_entry,
                    &mut traits,
                    &mut actions,
                    &mut reactions,
                    &mut legendary_actions,
                );
                current_entry = Some((e_name, e_desc));
            } else if let Some((_, ref mut desc)) = current_entry {
                desc.push(' ');
                desc.push_str(&plain);
            } else if section == Section::Actions {
                // Stop if we hit narrative spell text after actions ended.
                break;
            }
        }
    }

    flush_entry(
        section,
        &mut current_entry,
        &mut traits,
        &mut actions,
        &mut reactions,
        &mut legendary_actions,
    );

    // Extract the 6 ability scores (`FOR DEX CON INT SAG CHA`) cleanly.
    let keys = [
        ("str", "Force"),
        ("dex", "Dextérité"),
        ("con", "Constitution"),
        ("int", "Intelligence"),
        ("wis", "Sagesse"),
        ("cha", "Charisme"),
    ];

    let mut abilities_map = serde_json::Map::new();
    let mut pairs = extract_dnd_ability_pairs(&ability_chunk);
    if pairs.len() < 6 {
        let header_slice = block_text.split("\nACTIONS").next().unwrap_or(&block_text);
        let fallback_pairs = extract_dnd_ability_pairs(header_slice);
        if fallback_pairs.len() > pairs.len() {
            pairs = fallback_pairs;
        }
    }

    if pairs.len() >= 6 {
        for ((short_k, full_k), score) in keys.iter().zip(pairs.iter()) {
            abilities_map.insert((*short_k).into(), serde_json::json!(score));
            characteristics.insert((*full_k).into(), serde_json::json!(score));
        }
    } else {
        // Explicit label-to-score mapping (same line or next line) when < 6 pairs were extracted so missing FOR doesn't shift DEX..CHA.
        for (li, raw) in block_lines.iter().enumerate() {
            let plain = raw.replace("**", "");
            let trimmed = plain.trim();
            let mapped_line = match trimmed.trim_matches(':').to_uppercase().as_str() {
                "FOR" | "STR" => Some(("str", "Force")),
                "DEX" | "OEX" => Some(("dex", "Dextérité")),
                "CON" => Some(("con", "Constitution")),
                "INT" => Some(("int", "Intelligence")),
                "SAG" | "WIS" => Some(("wis", "Sagesse")),
                "CHA" => Some(("cha", "Charisme")),
                _ => None,
            };
            if let Some((sk, fk)) = mapped_line {
                if !abilities_map.contains_key(sk) {
                    if let Some(next_line) = block_lines.get(li + 1) {
                        if let Some(score) = extract_dnd_ability_pairs(next_line).into_iter().next()
                        {
                            abilities_map.insert(sk.into(), serde_json::json!(score));
                            characteristics.insert(fk.into(), serde_json::json!(score));
                            continue;
                        }
                    }
                }
            }
            let tokens: Vec<&str> = plain.split_whitespace().collect();
            for (ti, tok) in tokens.iter().enumerate() {
                let mapped = match tok.trim_matches(':').to_uppercase().as_str() {
                    "FOR" | "STR" => Some(("str", "Force")),
                    "DEX" | "OEX" => Some(("dex", "Dextérité")),
                    "CON" => Some(("con", "Constitution")),
                    "INT" => Some(("int", "Intelligence")),
                    "SAG" | "WIS" => Some(("wis", "Sagesse")),
                    "CHA" => Some(("cha", "Charisme")),
                    _ => None,
                };
                if let Some((sk, fk)) = mapped {
                    if !abilities_map.contains_key(sk) {
                        if let Some(next_tok) = tokens.get(ti + 1) {
                            let norm = normalize_ocr_digits(
                                next_tok.trim_matches(|c: char| !c.is_ascii_alphanumeric()),
                            );
                            if let Ok(score) = norm.parse::<i64>() {
                                if (1..=30).contains(&score) {
                                    abilities_map.insert(sk.into(), serde_json::json!(score));
                                    characteristics.insert(fk.into(), serde_json::json!(score));
                                }
                            }
                        }
                    }
                }
            }
        }
        if abilities_map.is_empty() && !pairs.is_empty() {
            for ((short_k, full_k), score) in keys.iter().zip(pairs.iter()) {
                abilities_map.insert((*short_k).into(), serde_json::json!(score));
                characteristics.insert((*full_k).into(), serde_json::json!(score));
            }
        }
    }

    if identity.is_empty() && characteristics.is_empty() {
        return None;
    }

    let system_label = if schema_id == "dnd_5e_2024" {
        "D&D 5e (Édition 2024)"
    } else {
        "D&D 5e (Édition 2014)"
    };
    let archetype_str = if size_type_alignment.is_empty() {
        "PNJ / Créature D&D 5e".to_string()
    } else {
        size_type_alignment.clone()
    };
    let bio_parts: Vec<String> = [
        (!hp_text.is_empty()).then(|| format!("PV {}", hp_text)),
        (!challenge.is_empty()).then(|| format!("FP {}", challenge)),
    ]
    .into_iter()
    .flatten()
    .collect();
    let bio = if bio_parts.is_empty() {
        format!("Statblock {} extrait pour {}.", system_label, name)
    } else {
        bio_parts.join(" • ")
    };
    let (extracted_desc, extracted_bg) = extract_narrative_lore(excerpt, name, true);

    Some(ExtractedStructuredPersona {
        name: name.to_string(),
        archetype: archetype_str,
        theater_system: system_label.to_string(),
        bio,
        sheet_data: serde_json::json!({
            "persona_category": "creature",
            "description": extracted_desc,
            "background": extracted_bg,
            "identity": identity,
            "characteristics": characteristics,
            "statblock": {
                "size_type_alignment": size_type_alignment,
                "ac_text": ac_text,
                "hp_text": hp_text,
                "speed_text": speed_text,
                "abilities": abilities_map,
                "saving_throws": saving_throws,
                "skills": skills,
                "damage_vulnerabilities": damage_vulnerabilities,
                "damage_resistances": damage_resistances,
                "damage_immunities": damage_immunities,
                "condition_immunities": condition_immunities,
                "senses": senses,
                "languages": languages,
                "challenge": challenge,
                "traits": traits,
                "actions": actions,
                "reactions": reactions,
                "legendary_actions": legendary_actions,
            }
        }),
    })
}

fn normalize_match_text(input: &str) -> String {
    let folded: String = input
        .to_lowercase()
        .chars()
        .map(|c| match c {
            'é' | 'è' | 'ê' | 'ë' => 'e',
            'à' | 'â' | 'ä' => 'a',
            'î' | 'ï' => 'i',
            'ô' | 'ö' => 'o',
            'ù' | 'û' | 'ü' => 'u',
            'ç' => 'c',
            'œ' => 'o',
            c if c.is_alphanumeric() => c,
            _ => ' ',
        })
        .collect();
    folded.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn entity_match_score(norm_query: &str, entity_name: &str) -> u8 {
    let norm_name = normalize_match_text(entity_name);
    if norm_name.len() < 3 {
        return 0;
    }
    if norm_query.contains(&norm_name) {
        return 100;
    }
    let query_words: Vec<&str> = norm_query.split_whitespace().collect();
    let name_words: Vec<&str> = norm_name
        .split_whitespace()
        .filter(|w| w.len() >= 3)
        .collect();
    if name_words.is_empty() {
        return 0;
    }
    if name_words.len() >= 2
        && name_words
            .iter()
            .all(|w| query_words.contains(w) || norm_query.contains(w))
    {
        return 80;
    }
    let generic_first = [
        "armure",
        "balai",
        "bete",
        "chauve",
        "cheval",
        "corbeau",
        "creature",
        "dragon",
        "epee",
        "esprit",
        "fantome",
        "fee",
        "fielon",
        "garde",
        "geant",
        "golem",
        "guerrier",
        "hutte",
        "loup",
        "mage",
        "monstre",
        "mort",
        "ombre",
        "ours",
        "portrait",
        "prince",
        "requin",
        "roi",
        "serviteur",
        "squelette",
        "zombi",
        "anneau",
        "baguette",
        "baton",
        "objet",
        "potion",
        "parchemin",
    ];
    if let Some(first) = name_words.first() {
        if first.len() >= 4
            && !generic_first.contains(first)
            && query_words.iter().any(|qw| qw == first)
        {
            return 60;
        }
    }
    let distinctive_hits = name_words
        .iter()
        .filter(|w| {
            w.len() >= 5 && !generic_first.contains(w) && query_words.iter().any(|qw| qw == *w)
        })
        .count();
    if distinctive_hits > 0 {
        return 30;
    }
    0
}

fn entity_matches_query(norm_query: &str, entity_name: &str) -> bool {
    entity_match_score(norm_query, entity_name) > 0
}

fn parse_item_from_excerpt(excerpt: &str, query: &str) -> Option<AttachedEntityCard> {
    let lines: Vec<&str> = excerpt.lines().map(str::trim).collect();
    let norm_query = normalize_match_text(query);
    let mut best: Option<AttachedEntityCard> = None;

    for (idx, raw) in lines.iter().enumerate() {
        let plain = raw.replace("**", "").trim().to_string();
        if plain.is_empty() || plain.len() > 120 {
            continue;
        }
        let lower = plain.to_lowercase();
        let has_type = lower.contains("objet merveilleux")
            || lower.contains("wondrous item")
            || lower.starts_with("anneau")
            || lower.starts_with("ring,")
            || lower.starts_with("baguette")
            || lower.starts_with("wand,")
            || lower.starts_with("bâton")
            || lower.starts_with("staff,")
            || lower.starts_with("potion")
            || lower.starts_with("parchemin")
            || lower.starts_with("scroll,")
            || lower.starts_with("arme (")
            || lower.starts_with("weapon (")
            || lower.starts_with("armure (")
            || lower.starts_with("armor (")
            || lower.contains("artéfact")
            || lower.contains("artifact");
        let has_rarity = lower.contains("commun")
            || lower.contains("peu courant")
            || lower.contains("rare")
            || lower.contains("légendaire")
            || lower.contains("artéfact")
            || lower.contains("common")
            || lower.contains("uncommon")
            || lower.contains("legendary")
            || lower.contains("artifact");

        if !(has_type && has_rarity) {
            continue;
        }

        // Find title just above the subtitle line.
        let mut item_name = String::new();
        for back in (idx.saturating_sub(3)..idx).rev() {
            let cand = lines[back]
                .replace("**", "")
                .trim_start_matches('#')
                .trim()
                .to_string();
            if cand.len() >= 3
                && cand.len() <= 65
                && !cand.ends_with('.')
                && !cand.contains(':')
                && cand
                    .chars()
                    .next()
                    .is_some_and(|c| c.is_alphabetic() && c.is_uppercase())
            {
                item_name = cand;
                break;
            }
        }
        if item_name.is_empty() {
            continue;
        }

        // Collect description paragraphs below until blank+ALL_CAPS heading or end.
        let mut desc_lines: Vec<String> = Vec::new();
        for next_raw in lines.iter().skip(idx + 1).take(22) {
            let p = next_raw.replace("**", "").trim().to_string();
            if p.is_empty() {
                if !desc_lines.is_empty() {
                    desc_lines.push(String::new());
                }
                continue;
            }
            let is_heading = p.len() >= 3
                && p.len() <= 55
                && p.chars().any(|c| c.is_alphabetic())
                && !p.chars().any(|c| c.is_lowercase());
            if is_heading && !desc_lines.is_empty() {
                break;
            }
            desc_lines.push(p);
        }
        let description = desc_lines
            .join("\n")
            .split("\n\n")
            .map(|para| para.split_whitespace().collect::<Vec<_>>().join(" "))
            .filter(|para| !para.is_empty())
            .collect::<Vec<_>>()
            .join("\n\n");

        let attunement = if lower.contains("harmonisation") || lower.contains("attunement") {
            "Harmonisation requise"
        } else {
            ""
        };
        let rarity = [
            "artéfact",
            "légendaire",
            "très rare",
            "peu courant",
            "rare",
            "commun",
            "artifact",
            "legendary",
            "very rare",
            "uncommon",
            "common",
        ]
        .iter()
        .find(|r| lower.contains(**r))
        .copied()
        .unwrap_or("Objet magique");

        let card = AttachedEntityCard {
            kind: "item".to_string(),
            id: None,
            name: item_name.clone(),
            archetype: Some(plain.clone()),
            theater_system: None,
            description,
            background: String::new(),
            sheet_data: serde_json::json!({}),
            item_meta: Some(serde_json::json!({
                "item_type": plain,
                "rarity": rarity,
                "attunement": attunement,
            })),
            source_origin: "extracted".to_string(),
        };

        if entity_matches_query(&norm_query, &item_name) {
            return Some(card);
        }
        if best.is_none() {
            best = Some(card);
        }
    }

    best
}

fn resolve_stored_entities_for_query(
    theater_path: &std::path::Path,
    query: &str,
) -> Vec<AttachedEntityCard> {
    let norm_query = normalize_match_text(query);
    if norm_query.is_empty() {
        return Vec::new();
    }

    let mut results = Vec::new();
    let personae_dir = theater_path.join("03_personae");

    if let Ok(entries) = std::fs::read_dir(&personae_dir) {
        for entry in entries.flatten() {
            let path = entry.path();
            let file_name = path.file_name().and_then(|s| s.to_str()).unwrap_or("");
            if !file_name.ends_with(".persona.json") {
                continue;
            }
            let Ok(raw) = std::fs::read_to_string(&path) else {
                continue;
            };
            let Ok(persona) = serde_json::from_str::<PersonaState>(&raw) else {
                continue;
            };
            if !entity_matches_query(&norm_query, &persona.name) {
                continue;
            }

            let sd = &persona.sheet_data;
            let cat = sd
                .get("persona_category")
                .and_then(|v| v.as_str())
                .unwrap_or("");
            let has_statblock = sd.get("statblock").map(|v| v.is_object()).unwrap_or(false);
            let is_npc = matches!(cat, "creature" | "dnd_npc" | "grog" | "npc")
                || (has_statblock && cat != "pc")
                || persona
                    .archetype
                    .as_deref()
                    .map(|a| {
                        let al = a.to_lowercase();
                        al.contains("pnj")
                            || al.contains("créature")
                            || al.contains("monstre")
                            || al.contains("bête")
                    })
                    .unwrap_or(false);

            let mut desc = sd
                .get("description")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .trim()
                .to_string();
            let bg = sd
                .get("background")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .trim()
                .to_string();
            if desc.is_empty() {
                let md_path = personae_dir.join(format!("{}.persona.md", persona.id));
                if let Ok(md_raw) = std::fs::read_to_string(md_path) {
                    let trimmed = md_raw.trim();
                    if !trimmed.starts_with("# Fiche de Personnage") {
                        desc = trimmed.chars().take(650).collect();
                    }
                }
            }

            results.push(AttachedEntityCard {
                kind: if is_npc { "npc" } else { "pc" }.to_string(),
                id: Some(persona.id.clone()),
                name: persona.name.clone(),
                archetype: persona.archetype.clone(),
                theater_system: Some(persona.theater_system.clone()),
                description: desc,
                background: bg,
                sheet_data: persona.sheet_data.clone(),
                item_meta: None,
                source_origin: "stored".to_string(),
            });
            if results.len() >= 3 {
                return results;
            }
        }
    }

    // Search 01_wiki for item notes (#item, #objet, #artefact, etc.)
    let wiki_root = theater_path.join("01_wiki");
    if let Ok(cats) = std::fs::read_dir(&wiki_root) {
        for cat_entry in cats.flatten() {
            if !cat_entry.file_type().map(|t| t.is_dir()).unwrap_or(false) {
                continue;
            }
            let category = cat_entry.file_name().to_string_lossy().to_string();
            let Ok(files) = std::fs::read_dir(cat_entry.path()) else {
                continue;
            };
            for file in files.flatten() {
                let p = file.path();
                if p.extension().and_then(|e| e.to_str()) != Some("md") {
                    continue;
                }
                let slug = p
                    .file_stem()
                    .and_then(|s| s.to_str())
                    .unwrap_or("note")
                    .to_string();
                let Ok(content) = std::fs::read_to_string(&p) else {
                    continue;
                };
                let lower = content.to_lowercase();
                let is_item_note = category.to_lowercase().contains("item")
                    || category.to_lowercase().contains("objet")
                    || lower.contains("#item")
                    || lower.contains("#objet")
                    || lower.contains("#artefact")
                    || lower.contains("#arme")
                    || lower.contains("#equipement")
                    || lower.contains("#équipement");
                if !is_item_note {
                    continue;
                }

                let heading_title = content
                    .lines()
                    .find_map(|l| l.trim().strip_prefix("# ").map(str::trim))
                    .unwrap_or("")
                    .to_string();
                let display_name = if !heading_title.is_empty() {
                    heading_title
                } else {
                    slug.replace('_', " ")
                };

                if !entity_matches_query(&norm_query, &display_name)
                    && !entity_matches_query(&norm_query, &slug.replace('_', " "))
                {
                    continue;
                }

                let body_clean = content
                    .lines()
                    .filter(|l| {
                        let t = l.trim();
                        !t.starts_with("# ") && !t.starts_with("---") && !t.starts_with("tags:")
                    })
                    .collect::<Vec<_>>()
                    .join("\n")
                    .trim()
                    .to_string();

                results.push(AttachedEntityCard {
                    kind: "item".to_string(),
                    id: Some(format!("{}/{}", category, slug)),
                    name: display_name,
                    archetype: Some("Objet du Codex".to_string()),
                    theater_system: None,
                    description: body_clean.chars().take(900).collect(),
                    background: String::new(),
                    sheet_data: serde_json::json!({}),
                    item_meta: Some(serde_json::json!({
                        "item_type": category,
                        "rarity": "Codex",
                        "attunement": "",
                    })),
                    source_origin: "stored".to_string(),
                });
                if results.len() >= 3 {
                    return results;
                }
            }
        }
    }

    results
}

fn try_extract_card_from_window(
    window: &str,
    query: &str,
    schema_id: &str,
) -> Option<AttachedEntityCard> {
    let norm_query = normalize_match_text(query);
    let hits = scan_text_for_character_hits(window, schema_id);
    let chosen_hit = hits
        .iter()
        .find(|h| entity_matches_query(&norm_query, &h.name))
        .or_else(|| hits.first());

    if let Some(hit) = chosen_hit {
        if schema_id.starts_with("dnd_5e")
            || (schema_id == "generic"
                && (window.to_lowercase().contains("classe d'armure")
                    || window.to_lowercase().contains("armor class")))
        {
            if let Some(parsed) = parse_dnd_5e_stat_block(&hit.name, &hit.excerpt, schema_id) {
                let sd = &parsed.sheet_data;
                return Some(AttachedEntityCard {
                    kind: "npc".to_string(),
                    id: None,
                    name: parsed.name,
                    archetype: Some(parsed.archetype),
                    theater_system: Some(parsed.theater_system),
                    description: sd
                        .get("description")
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .to_string(),
                    background: sd
                        .get("background")
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .to_string(),
                    sheet_data: parsed.sheet_data,
                    item_meta: None,
                    source_origin: "extracted".to_string(),
                });
            }
        }
        if schema_id == "ars_magica_5e" || window.to_lowercase().contains("characteristics:") {
            if let Some(parsed) = parse_ars_magica_stat_block(&hit.name, &hit.excerpt) {
                let sd = &parsed.sheet_data;
                let cat = sd
                    .get("persona_category")
                    .and_then(|v| v.as_str())
                    .unwrap_or("magus");
                return Some(AttachedEntityCard {
                    kind: if matches!(cat, "creature" | "grog") {
                        "npc"
                    } else {
                        "pc"
                    }
                    .to_string(),
                    id: None,
                    name: parsed.name,
                    archetype: Some(parsed.archetype),
                    theater_system: Some(parsed.theater_system),
                    description: sd
                        .get("description")
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .to_string(),
                    background: sd
                        .get("background")
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .to_string(),
                    sheet_data: parsed.sheet_data,
                    item_meta: None,
                    source_origin: "extracted".to_string(),
                });
            }
        }
    }

    parse_item_from_excerpt(window, query)
}

async fn extract_entities_from_citations(
    theater_path: &std::path::Path,
    citations: &[dramatis_rag::archivist::Citation],
    selected_sources: &[String],
    query: &str,
    schema_id: &str,
) -> Vec<AttachedEntityCard> {
    let norm_query = normalize_match_text(query);
    let mut results: Vec<AttachedEntityCard> = Vec::new();
    let mut seen_names: std::collections::HashSet<String> = std::collections::HashSet::new();

    // 1. Fast pass directly on citation snippets (only keep snippets that actually match query, or store first fallback)
    let mut fallback_card: Option<AttachedEntityCard> = None;
    for cit in citations {
        if let Some(card) = try_extract_card_from_window(&cit.snippet, query, schema_id) {
            if entity_matches_query(&norm_query, &card.name) {
                if seen_names.insert(card.name.to_lowercase()) {
                    results.push(card);
                    if results.len() >= 2 {
                        return results;
                    }
                }
            } else if fallback_card.is_none() {
                fallback_card = Some(card);
            }
        }
    }

    if !results.is_empty() {
        return results;
    }

    // 2. Wider window pass on cited source files (prioritizing filenames matching query words)
    let query_tokens: Vec<String> = norm_query
        .split_whitespace()
        .filter(|w| w.len() >= 4)
        .map(str::to_string)
        .collect();
    let mut prioritized_cits: Vec<&dramatis_rag::archivist::Citation> = citations.iter().collect();
    prioritized_cits.sort_by_key(|cit| {
        let norm_file = normalize_match_text(&cit.source_file);
        let hits_name = query_tokens.iter().any(|t| norm_file.contains(t));
        if hits_name {
            0usize
        } else {
            1usize
        }
    });

    let mut checked_files: std::collections::HashSet<String> = std::collections::HashSet::new();
    for cit in prioritized_cits {
        let rel = cit
            .source_file
            .trim_start_matches("00_sources/")
            .trim_start_matches("00_sources\\");
        let safe_name = std::path::Path::new(rel)
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or("")
            .to_string();
        if safe_name.is_empty() || !checked_files.insert(safe_name.clone()) {
            continue;
        }
        let full_path = theater_path.join("00_sources").join(&safe_name);
        if !full_path.exists() {
            continue;
        }

        let path_clone = full_path.clone();
        let full_text = tokio::task::spawn_blocking(move || {
            dramatis_ingest::extract_document_text(&path_clone).unwrap_or_default()
        })
        .await
        .unwrap_or_default();

        if full_text.trim().is_empty() {
            continue;
        }

        let lines: Vec<&str> = full_text.lines().collect();
        let center = cit
            .line_number
            .map(|l| l.saturating_sub(1).min(lines.len().saturating_sub(1)))
            .unwrap_or(0);
        let start = center.saturating_sub(35);
        let end = (center + 75).min(lines.len());
        let window = lines[start..end].join("\n");

        if let Some(card) = try_extract_card_from_window(&window, query, schema_id) {
            if entity_matches_query(&norm_query, &card.name)
                && seen_names.insert(card.name.to_lowercase())
            {
                results.push(card);
                if results.len() >= 2 {
                    return results;
                }
            } else if fallback_card.is_none() {
                fallback_card = Some(card);
            }
        }

        if results.is_empty() {
            // Also scan the full document once for the strongest query name hit
            let hits = scan_text_for_character_hits(&full_text, schema_id);
            let best_hit = hits
                .into_iter()
                .filter_map(|h| {
                    let s = entity_match_score(&norm_query, &h.name);
                    (s > 0).then_some((s, h))
                })
                .max_by_key(|(s, _)| *s)
                .map(|(_, h)| h);
            if let Some(hit) = best_hit {
                if let Some(card) = try_extract_card_from_window(&hit.excerpt, query, schema_id) {
                    if seen_names.insert(card.name.to_lowercase()) {
                        results.push(card);
                        if results.len() >= 2 {
                            return results;
                        }
                    }
                }
            }
            // Or scan full text for an explicit item hit matching query
            if results.is_empty() {
                if let Some(item_card) = parse_item_from_excerpt(&full_text, query) {
                    if entity_matches_query(&norm_query, &item_card.name)
                        && seen_names.insert(item_card.name.to_lowercase())
                    {
                        results.push(item_card);
                        return results;
                    }
                }
            }
        }

        if checked_files.len() >= 6 {
            break;
        }
    }

    // 3. Fast fallback pass across remaining selected_sources (or 00_sources/) that already have instant text or ocr_cache
    if results.is_empty() {
        let mut extra_files: Vec<String> = selected_sources
            .iter()
            .filter_map(|s| {
                std::path::Path::new(
                    s.trim_start_matches("00_sources/")
                        .trim_start_matches("00_sources\\"),
                )
                .file_name()
                .and_then(|f| f.to_str())
                .map(str::to_string)
            })
            .collect();
        if extra_files.is_empty() {
            if let Ok(entries) = std::fs::read_dir(theater_path.join("00_sources")) {
                for entry in entries.flatten() {
                    if let Some(fname) = entry.file_name().to_str() {
                        extra_files.push(fname.to_string());
                    }
                }
            }
        }

        for safe_name in extra_files {
            if checked_files.contains(&safe_name) {
                continue;
            }
            let full_path = theater_path.join("00_sources").join(&safe_name);
            if !full_path.exists() {
                continue;
            }
            let ext = full_path
                .extension()
                .and_then(|e| e.to_str())
                .unwrap_or("")
                .to_lowercase();
            let cache_hit = std::fs::metadata(&full_path)
                .ok()
                .map(|m| {
                    theater_path
                        .join(format!("04_index/ocr_cache/{}.{}.txt", safe_name, m.len()))
                        .exists()
                })
                .unwrap_or(false);
            if ext == "pdf" && !cache_hit {
                // Avoid slow uncached OCR inside chat fallback; still fast for native PDFs or check only if native < 1s? Allow extract_document_text only if small or cached, wait: native PDFs like PHB/Xanathar work in ~0.3s, but Strahd has cache_hit=true!
                let sz = std::fs::metadata(&full_path).map(|m| m.len()).unwrap_or(0);
                if sz > 60_000_000 {
                    continue;
                }
            }
            checked_files.insert(safe_name);

            let path_clone = full_path.clone();
            let full_text = tokio::task::spawn_blocking(move || {
                dramatis_ingest::extract_document_text(&path_clone).unwrap_or_default()
            })
            .await
            .unwrap_or_default();
            if full_text.trim().is_empty() {
                continue;
            }

            let hits = scan_text_for_character_hits(&full_text, schema_id);
            let best_hit = hits
                .into_iter()
                .filter_map(|h| {
                    let s = entity_match_score(&norm_query, &h.name);
                    (s >= 60).then_some((s, h))
                })
                .max_by_key(|(s, _)| *s)
                .map(|(_, h)| h);
            if let Some(hit) = best_hit {
                if let Some(card) = try_extract_card_from_window(&hit.excerpt, query, schema_id) {
                    if seen_names.insert(card.name.to_lowercase()) {
                        results.push(card);
                        return results;
                    }
                }
            }
            if let Some(item_card) = parse_item_from_excerpt(&full_text, query) {
                if entity_match_score(&norm_query, &item_card.name) >= 60
                    && seen_names.insert(item_card.name.to_lowercase())
                {
                    results.push(item_card);
                    return results;
                }
            }
        }
    }

    if results.is_empty() {
        if let Some(fb) = fallback_card {
            if entity_matches_query(&norm_query, &fb.name) {
                results.push(fb);
            }
        }
    }

    results
}

async fn extract_one_persona_handler(
    State(state): State<Arc<AppState>>,
    Path(_id): Path<String>,
    Json(payload): Json<ExtractOnePersonaRequest>,
) -> Result<Json<ExtractedStructuredPersona>, (StatusCode, String)> {
    let schema_label = payload.schema_id.as_deref().unwrap_or("ars_magica_5e");
    if schema_label == "ars_magica_5e" {
        if let Some(parsed_am5) = parse_ars_magica_stat_block(&payload.name, &payload.excerpt) {
            return Ok(Json(parsed_am5));
        }
    }
    if schema_label.starts_with("dnd_5e") {
        if let Some(parsed_dnd) =
            parse_dnd_5e_stat_block(&payload.name, &payload.excerpt, schema_label)
        {
            return Ok(Json(parsed_dnd));
        }
    }

    let providers =
        dramatis_orchestrator::ConfigRegistry::load_global_providers(&state.workspaces_root);
    let gemini_key = providers
        .gemini
        .api_key
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());

    let mut targets: Vec<(String, String, Option<String>)> = vec![(
        format!(
            "{}/chat/completions",
            providers.llamacpp.base_url.trim_end_matches('/')
        ),
        "default-local-model".to_string(),
        None,
    )];
    if let Some(key) = gemini_key {
        targets.push((
            format!(
                "{}/chat/completions",
                providers.gemini.base_url.trim_end_matches('/')
            ),
            "gemini-2.5-flash".to_string(),
            Some(format!("Bearer {}", key)),
        ));
    }

    let schema_label = payload.schema_id.as_deref().unwrap_or("ars_magica_5e");
    let sheet_schema_prompt = if schema_label.starts_with("dnd_5e") {
        "- archetype (string, ex: Classe & Niveau ou Type/Taille)\n\
        - theater_system (string, 'D&D 5e (Édition 2014)' ou 'D&D 5e (Édition 2024)')\n\
        - bio (string courte en français)\n\
        - sheet_data: {\n\
          description: (string, description physique et comportementale tirée de l'extrait),\n\
          background: (string, origines, rôle et histoire tirés de l'extrait),\n\
          identity: { class_level, race, background, alignment, armor_class, initiative, speed, proficiency_bonus, hit_dice },\n\
          characteristics: { Force, Dextérité, Constitution, Intelligence, Sagesse, Charisme },\n\
          saving_throws: { save_str, save_dex, save_con, save_int, save_wis, save_cha },\n\
          skills: [ { name, ability, bonus, proficient } ],\n\
          attacks_spells: [ { name, level, attack_dc, damage } ],\n\
          features_traits: [ { name, source, description } ]\n\
        }"
    } else if schema_label.starts_with("shadowrun") {
        let target_mode = payload.target_mode.as_deref().unwrap_or("pc");
        if target_mode == "contact" {
            "- archetype (string, rôle du contact ex: Fixer, Charcudoc, Contrebandier, Receleur, M. Johnson)\n\
            - theater_system (string, 'Shadowrun 6e Édition' ou 'Shadowrun : Anarchy')\n\
            - bio (string courte en français résumant le contact)\n\
            - sheet_data: {\n\
              description: (string, description physique, personnalité et zone d'influence tirées de l'extrait),\n\
              background: (string, origines, réseau, accroches de scénario et services tirés de l'extrait),\n\
              identity: { metatype, archetype, loyalty (entier 1-6), connection (entier 1-12), affiliation, services, meeting_places (string, lieux de rencontre si mentionnés), similar_contacts (string, contacts similaires si mentionnés), knowledge_skills (string, liste des connaissances du bloc si présentes), defense_rating, attack_rating, initiative, actions, movement (string, par défaut '10/15/+1' si non précisé), essence },\n\
              characteristics: { Constitution, Agilité, Réaction, Force, Volonté, Logique, Intuition, Charisme, Chance, Magie_Résonance } (NOTE : dans les tableaux de contacts SR6, les colonnes abrégées 'C A R F V L I C ESS' correspondent dans l'ordre à Constitution, Agilité, Réaction, Force, Volonté, Logique, Intuition, Charisme, Essence — extrais les valeurs exactes du bloc correspondant au contact !),\n\
              skills: [ { name, rating, specialization } ],\n\
              weapons: [ { name, dv, ar, mode_ammo, notes } ],\n\
              gear: [ { name, category, notes } ]\n\
            }"
        } else if target_mode == "npc" {
            "- archetype (string, rôle de PNJ/antagoniste/créature ex: Brute d'Humanis, Go-ganger, Esprit, Lieutenante)\n\
            - theater_system (string, 'Shadowrun 6e Édition' ou 'Shadowrun : Anarchy')\n\
            - bio (string courte en français)\n\
            - sheet_data: {\n\
              description: (string, description physique et tactique tirée de l'extrait),\n\
              background: (string, comportements, faction et notes tactiques tirés de l'extrait),\n\
              identity: { metatype, archetype, professionalism (entier ou indice), defense_rating, attack_rating, initiative, actions, movement (string, par défaut '10/15/+1' si non précisé), essence },\n\
              characteristics: { Constitution, Agilité, Réaction, Force, Volonté, Logique, Intuition, Charisme, Chance, Magie_Résonance },\n\
              skills: [ { name, rating, specialization } ],\n\
              qualities: [ { name, kind, notes } ],\n\
              weapons: [ { name, dv (valeurs numériques réelles ex: '4P' ou '3E', jamais de puces '•'), ar (valeurs d'IA numériques réelles ex: '10/10/8/-/-', jamais de puces '•'), mode_ammo, notes } ],\n\
              augmentations: [ { name, grade, essence_cost, notes } ],\n\
              magic_matrix: [ { name, category, drain, notes } ],\n\
              gear: [ { name, category, notes } ]\n\
            }"
        } else {
            "- archetype (string, ex: Samouraï des rues, Decker, Mage, Rigger, Adepte)\n\
            - theater_system (string, 'Shadowrun 6e Édition' ou 'Shadowrun : Anarchy')\n\
            - bio (string courte en français)\n\
            - sheet_data: {\n\
              description: (string, description physique et comportementale tirée de l'extrait),\n\
              background: (string, origines, connaissances, langues et histoire tirés de l'extrait),\n\
              identity: { metatype, archetype, lifestyle, nuyen (nombre entier/décimal brut sans symbole ¥), karma, defense_rating, attack_rating, initiative, actions, movement (string, par défaut '10/15/+1' si non précisé), street_cred, notoriety, essence },\n\
              characteristics: { Constitution, Agilité, Réaction, Force, Volonté, Logique, Intuition, Charisme, Chance, Magie_Résonance },\n\
              skills: [ { name, rating, specialization } ],\n\
              qualities: [ { name, kind, notes } ],\n\
              weapons: [ { name, dv (valeurs numériques réelles ex: '4P' ou '3E', jamais de puces '•'), ar (valeurs d'IA numériques réelles ex: '10/10/8/-/-', jamais de puces '•'), mode_ammo, notes } ],\n\
              augmentations: [ { name, grade, essence_cost, notes } ],\n\
              magic_matrix: [ { name, category, drain, notes } ],\n\
              vehicles: [ { name, notes } ],\n\
              gear: [ { name, category, notes } ],\n\
              contacts_gear: [ { name, rating, notes } ]\n\
            }"
        }
    } else {
        "- archetype (string, ex: Maison ou rôle)\n\
        - theater_system (string, 'Ars Magica 5e')\n\
        - bio (string courte en français)\n\
        - sheet_data: {\n\
          description: (string, description physique et comportementale tirée de l'extrait),\n\
          background: (string, origines, rôle et histoire tirés de l'extrait),\n\
          identity: { house, covenant, age, apparent_age, confidence_score, confidence_points, decrepitude, warping, sigil },\n\
          characteristics: { Intelligence, Perception, Force, Endurance, Présence, Communication, Dextérité, Vivacité },\n\
          techniques: { Creo, Intellego, Muto, Perdo, Rego },\n\
          forms: { Animal, Aquam, Auram, Corpus, Herbam, Ignem, Imaginem, Mentem, Terram, Vim },\n\
          abilities: [ { name, specialty, score, xp } ],\n\
          virtues_flaws: [ { name, kind, cost, notes } ],\n\
          spells: [ { name, art, level, range_duration_target, mastery, notes } ],\n\
          traits_reputations: [ { name, score, kind } ]\n\
        }"
    };

    let prompt = format!(
        "/no_think Extrais la fiche complète du personnage '{}' au format {} depuis l'extrait suivant.\n\
        Réponds UNIQUEMENT avec un objet JSON valide (aucun texte autour), ayant exactement les clés :\n\
        - name (string : utilise '{}' sauf si un vrai nom propre de personnage figure dans le titre de la fiche ; ignore absolument tout nom provenant d'un filigrane, pied de page, mention \"Exemplaire de\", \"Téléchargé par\", adresse e-mail ou numéro de commande)\n\
        {}\n\nExtrait:\n{}",
        payload.name, schema_label, payload.name, sheet_schema_prompt, payload.excerpt
    );

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(120))
        .build()
        .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;

    let mut raw_content: Option<String> = None;
    for (endpoint, model, auth_header) in targets {
        let mut body = serde_json::json!({
            "model": model,
            "temperature": 0.1,
            "max_tokens": 4096,
            "response_format": { "type": "json_object" },
            "messages": [
                { "role": "system", "content": "/no_think Tu es L'Intendant de Dramatis. Réponds uniquement par un objet JSON valide." },
                { "role": "user", "content": prompt }
            ]
        });
        if auth_header.is_none() {
            body["chat_template_kwargs"] = serde_json::json!({ "enable_thinking": false });
        }
        let mut req = client.post(&endpoint).json(&body);
        if let Some(auth) = auth_header {
            req = req.header("Authorization", auth);
        }
        if let Ok(resp) = req.send().await {
            if resp.status().is_success() {
                if let Ok(json_val) = resp.json::<serde_json::Value>().await {
                    if let Some(content) = json_val
                        .pointer("/choices/0/message/content")
                        .and_then(|v| v.as_str())
                    {
                        if !content.trim().is_empty() {
                            raw_content = Some(content.to_string());
                            break;
                        }
                    }
                }
            }
        }
    }

    let content = raw_content.unwrap_or_default();
    let without_think = if let Some(end_idx) = content.find("</think>") {
        &content[end_idx + "</think>".len()..]
    } else {
        content.as_str()
    };
    let json_slice = match (without_think.find('{'), without_think.rfind('}')) {
        (Some(start), Some(end)) if end > start => &without_think[start..=end],
        _ => without_think.trim(),
    };

    let mut parsed = match serde_json::from_str::<ExtractedStructuredPersona>(json_slice) {
        Ok(p) => p,
        Err(_) => {
            let val = serde_json::from_str::<serde_json::Value>(json_slice).map_err(|_| {
                (
                    StatusCode::BAD_GATEWAY,
                    "Échec de l'extraction structurée depuis la source (réponse LLM invalide). Réessayez."
                        .to_string(),
                )
            })?;
            let obj = val.as_object().ok_or((
                StatusCode::BAD_GATEWAY,
                "Échec de l'extraction structurée depuis la source (réponse LLM invalide). Réessayez."
                    .to_string(),
            ))?;
            let str_field = |key: &str| -> String {
                obj.get(key)
                    .and_then(|v| v.as_str())
                    .map(str::trim)
                    .unwrap_or("")
                    .to_string()
            };
            let default_system = if schema_label.starts_with("shadowrun") {
                "Shadowrun 6e Édition"
            } else if schema_label.starts_with("dnd_5e") {
                "D&D 5e (Édition 2014)"
            } else {
                "Ars Magica 5e"
            };
            let name_val = str_field("name");
            let system_val = str_field("theater_system");
            let sheet_data = obj
                .get("sheet_data")
                .cloned()
                .unwrap_or_else(|| serde_json::json!({}));
            if !sheet_data.is_object() {
                return Err((
                    StatusCode::BAD_GATEWAY,
                    "Échec de l'extraction structurée depuis la source (réponse LLM invalide). Réessayez."
                        .to_string(),
                ));
            }
            ExtractedStructuredPersona {
                name: if name_val.is_empty() {
                    payload.name.clone()
                } else {
                    name_val
                },
                archetype: str_field("archetype"),
                theater_system: if system_val.is_empty() {
                    default_system.to_string()
                } else {
                    system_val
                },
                bio: str_field("bio"),
                sheet_data,
            }
        }
    };

    let parsed_name_lower = parsed.name.trim().to_lowercase();
    let looks_like_watermark = parsed_name_lower.is_empty()
        || parsed_name_lower.contains('@')
        || payload.excerpt.lines().any(|line| {
            let ll = line.to_lowercase();
            ll.contains(&parsed_name_lower)
                && (ll.contains("exemplaire")
                    || ll.contains("télécharg")
                    || ll.contains("telecharg")
                    || ll.contains("commande")
                    || ll.contains("order #")
                    || ll.contains("licensed to")
                    || ll.contains("drivethru")
                    || ll.contains("black book")
                    || ll.contains('@'))
        });
    if looks_like_watermark {
        parsed.name = payload.name.clone();
    }

    Ok(Json(parsed))
}

async fn validate_sr6_creation_handler(
    Json(payload): Json<ShadowrunPriorityInput>,
) -> Json<CreationValidationResult> {
    Json(CharacterCreationEngine::validate_shadowrun_priority(
        &payload,
    ))
}

async fn validate_ars_creation_handler(
    Json(payload): Json<ArsMagicaCreationInput>,
) -> Json<CreationValidationResult> {
    Json(CharacterCreationEngine::validate_ars_magica(&payload, true))
}

async fn evaluate_artificer_handler(
    Json(payload): Json<HermeticCraftInput>,
) -> Json<HermeticCraftVerdict> {
    Json(ArtificerEngine::evaluate_hermetic_project(&payload))
}

async fn get_alliance_handler(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
) -> Result<Json<AllianceState>, StatusCode> {
    let cov_path = state
        .workspaces_root
        .join(normalize_theater_dir(&id))
        .join("03_personae/alliance.json");
    if cov_path.exists() {
        let cov = AllianceState::load_from_file(&cov_path)
            .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
        Ok(Json(cov))
    } else {
        Err(StatusCode::NOT_FOUND)
    }
}

async fn resolve_downtime_handler(
    Json(payload): Json<DowntimeActivity>,
) -> Json<DowntimeResolutionResult> {
    Json(DowntimeEngine::resolve_season(&payload))
}

async fn get_party_ledger_handler(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
) -> Result<Json<PartyLedger>, StatusCode> {
    let ledger_path = state
        .workspaces_root
        .join(normalize_theater_dir(&id))
        .join("03_personae/party_ledger.json");
    let ledger = PartyLedger::load_or_create(&ledger_path, &id)
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    Ok(Json(ledger))
}

// ============================================================================
// MODULE 6 : STAGE MANAGER, CHANNELS, INTERCEPTION, RESOLUTION & EVENT LOGS
// ============================================================================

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

async fn get_default_scene_topology_handler() -> Json<SceneTopology> {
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

async fn filter_stage_message_handler(
    Json(payload): Json<FilterMessageRequest>,
) -> Json<FilterMessageResponse> {
    let allowed = StageChannelRouter::is_recipient_allowed(
        &payload.channel,
        &payload.recipient_id,
        payload.is_gm,
    );
    Json(FilterMessageResponse { allowed })
}

async fn evaluate_interception_handler(
    Json(payload): Json<EvaluateInterceptionRequest>,
) -> Json<InterceptionVerdict> {
    Json(DeterministicInterceptionEngine::evaluate_interception(
        &payload.hook,
        &payload.message_content,
    ))
}

async fn stage_resolve_intention_handler(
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

async fn list_session_logs_handler(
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

async fn rewind_stage_handler(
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

fn build_hybrid_batch_docs(
    doc_id: &str,
    file_name: &str,
    rel_path: &str,
    text_content: &str,
) -> Vec<HybridBatchDoc> {
    let is_markdown = rel_path.to_ascii_lowercase().ends_with(".md")
        || rel_path.to_ascii_lowercase().ends_with(".markdown");
    let mut raw_segments: Vec<(String, String)> = Vec::new();
    if is_markdown {
        let sections = MarkdownDocParser::parse(text_content);
        if sections.is_empty() {
            raw_segments.push((file_name.to_string(), text_content.to_string()));
        } else {
            for (idx, sec) in sections.iter().enumerate() {
                let title = if sec.title.is_empty() {
                    format!("{} (Section {})", file_name, idx + 1)
                } else {
                    format!("{} > {}", file_name, sec.title)
                };
                raw_segments.push((title, sec.content.clone()));
            }
        }
    } else {
        raw_segments.push((file_name.to_string(), text_content.to_string()));
    }

    let mut docs: Vec<HybridBatchDoc> = Vec::new();
    let mut chunk_counter: usize = 0;

    for (seg_title, seg_body) in raw_segments {
        let trimmed = seg_body.trim();
        if trimmed.is_empty() {
            continue;
        }
        let total_chars: usize = trimmed.chars().count();
        if total_chars <= 2200 {
            chunk_counter += 1;
            docs.push(HybridBatchDoc {
                doc_id: format!("{}_{}", doc_id, chunk_counter),
                title: seg_title,
                body: trimmed.to_string(),
                source_path: rel_path.to_string(),
                page: Some(chunk_counter as u32),
                embedding: None,
            });
            continue;
        }

        let lines: Vec<&str> = trimmed.lines().collect();
        let mut start_line = 0usize;
        while start_line < lines.len() {
            let mut end_line = start_line;
            let mut cur_len = 0usize;
            while end_line < lines.len() {
                let line_len = lines[end_line].chars().count() + 1;
                if cur_len + line_len > 1600 {
                    break;
                }
                cur_len += line_len;
                end_line += 1;
            }
            if end_line == start_line {
                let chars: Vec<char> = lines[start_line].chars().collect();
                let mut offset = 0usize;
                while offset < chars.len() {
                    let take_end = (offset + 1600).min(chars.len());
                    let piece: String = chars[offset..take_end].iter().collect();
                    chunk_counter += 1;
                    docs.push(HybridBatchDoc {
                        doc_id: format!("{}_{}", doc_id, chunk_counter),
                        title: format!("{} (Extrait {})", seg_title, chunk_counter),
                        body: piece,
                        source_path: rel_path.to_string(),
                        page: Some(chunk_counter as u32),
                        embedding: None,
                    });
                    if take_end >= chars.len() {
                        break;
                    }
                    offset = take_end.saturating_sub(200);
                }
                start_line += 1;
                continue;
            }

            let chunk_text = lines[start_line..end_line].join("\n").trim().to_string();
            if !chunk_text.is_empty() {
                chunk_counter += 1;
                docs.push(HybridBatchDoc {
                    doc_id: format!("{}_{}", doc_id, chunk_counter),
                    title: format!("{} (Extrait {})", seg_title, chunk_counter),
                    body: chunk_text,
                    source_path: rel_path.to_string(),
                    page: Some(chunk_counter as u32),
                    embedding: None,
                });
            }

            if end_line >= lines.len() {
                break;
            }
            let mut overlap_chars = 0usize;
            let mut next_start = end_line;
            while next_start > start_line + 1 && overlap_chars < 200 {
                next_start -= 1;
                overlap_chars += lines[next_start].chars().count() + 1;
            }
            start_line = next_start.max(start_line + 1);
        }
    }

    docs
}

async fn compute_batch_embeddings(
    workspaces_root: &std::path::Path,
    texts: &[String],
) -> (Vec<Option<Vec<f32>>>, String, bool) {
    if texts.is_empty() {
        return (Vec::new(), String::new(), false);
    }
    let embed_cfg = ConfigRegistry::load_global_providers(workspaces_root).llamacpp_embeddings;
    if !embed_cfg.enabled || embed_cfg.base_url.trim().is_empty() {
        return (vec![None; texts.len()], embed_cfg.model_id, false);
    }
    let client = SouffleurClient::new(true);
    let mut out: Vec<Option<Vec<f32>>> = Vec::with_capacity(texts.len());
    let mut any_online = false;
    let mut consecutive_failures = 0usize;
    let deadline = std::time::Instant::now() + std::time::Duration::from_secs(40);

    for chunk in texts.chunks(8) {
        if consecutive_failures >= 2 || std::time::Instant::now() >= deadline {
            for _ in chunk {
                out.push(None);
            }
            continue;
        }
        match tokio::time::timeout(
            std::time::Duration::from_secs(10),
            client.embed(&embed_cfg.base_url, &embed_cfg.model_id, chunk),
        )
        .await
        {
            Ok(Ok(vecs)) if vecs.len() == chunk.len() => {
                any_online = true;
                consecutive_failures = 0;
                for v in vecs {
                    out.push(if v.is_empty() { None } else { Some(v) });
                }
            }
            _ => {
                consecutive_failures += 1;
                for _ in chunk {
                    out.push(None);
                }
            }
        }
    }
    (out, embed_cfg.model_id, any_online)
}

#[derive(Serialize)]
pub struct ReindexResponse {
    pub ok: bool,
    pub sources_reindexed: usize,
    pub wiki_notes_reindexed: usize,
    pub chunks_indexed: usize,
    pub embeddings_computed: usize,
    pub embeddings_online: bool,
}

async fn reindex_theater_handler(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
) -> Result<Json<ReindexResponse>, (StatusCode, String)> {
    let theater_path = state.workspaces_root.join(normalize_theater_dir(&id));
    if !theater_path.exists() {
        return Err((
            StatusCode::NOT_FOUND,
            format!("Univers introuvable: {}", id),
        ));
    }
    let _ws = TheaterWorkspace::open(&theater_path)
        .map_err(|e| (StatusCode::NOT_FOUND, e.to_string()))?;

    let index_dir = theater_path.join("04_index");
    // Remove derived index stores cleanly while preserving orchestrator.sqlite, 00_sources/, 01_wiki/, 03_personae/
    for dir_name in ["tantivy", "vectors"] {
        let dir_path = index_dir.join(dir_name);
        if dir_path.exists() {
            let _ = std::fs::remove_dir_all(&dir_path);
        }
    }
    for file_name in [
        "vectors.sqlite",
        "vectors.sqlite-wal",
        "vectors.sqlite-shm",
        "manifest.sqlite",
        "manifest.sqlite-wal",
        "manifest.sqlite-shm",
        "knowledge_graph.sqlite",
        "knowledge_graph.sqlite-wal",
        "knowledge_graph.sqlite-shm",
    ] {
        let f_path = index_dir.join(file_name);
        if f_path.exists() {
            let _ = std::fs::remove_file(&f_path);
        }
    }

    std::fs::create_dir_all(&index_dir)
        .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;
    TheaterDatabaseInitializer::init_manifest_db(index_dir.join("manifest.sqlite"))
        .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;
    let mut engine = HybridSearchEngine::open_or_create(&index_dir, &theater_path)
        .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;

    let mut all_docs: Vec<HybridBatchDoc> = Vec::new();
    let mut sources_reindexed = 0usize;
    let mut wiki_notes_reindexed = 0usize;

    // 1. Scan 00_sources/
    let sources_dir = theater_path.join("00_sources");
    if let Ok(entries) = std::fs::read_dir(&sources_dir) {
        let mut files: Vec<PathBuf> = entries
            .flatten()
            .map(|e| e.path())
            .filter(|p| p.is_file())
            .collect();
        files.sort();
        for p in files {
            let safe_name = p
                .file_name()
                .and_then(|s| s.to_str())
                .unwrap_or("source")
                .to_string();
            let ext = p
                .extension()
                .and_then(|e| e.to_str())
                .unwrap_or("")
                .to_ascii_lowercase();
            if !matches!(ext.as_str(), "pdf" | "md" | "txt") {
                continue;
            }
            let text_content = if ext == "pdf" {
                let p_clone = p.clone();
                tokio::task::spawn_blocking(move || {
                    dramatis_ingest::PdfDocParser::extract_text(&p_clone).unwrap_or_default()
                })
                .await
                .unwrap_or_default()
            } else {
                std::fs::read_to_string(&p).unwrap_or_default()
            };
            if text_content.trim().is_empty() {
                continue;
            }
            sources_reindexed += 1;
            let rel_path = format!("00_sources/{}", safe_name);
            let doc_id = safe_name
                .to_lowercase()
                .replace(|c: char| !c.is_alphanumeric() && c != '.', "_");
            let _ = engine.upsert_graph_entity(
                &doc_id,
                &safe_name,
                "sources",
                &rel_path,
                &text_content.chars().take(240).collect::<String>(),
            );

            all_docs.extend(build_hybrid_batch_docs(
                &doc_id,
                &safe_name,
                &rel_path,
                &text_content,
            ));
        }
    }

    // 2. Scan 01_wiki/<category>/*.md
    let wiki_root = theater_path.join("01_wiki");
    if let Ok(cats) = std::fs::read_dir(&wiki_root) {
        for cat_entry in cats.flatten() {
            if !cat_entry.file_type().map(|t| t.is_dir()).unwrap_or(false) {
                continue;
            }
            let category = cat_entry.file_name().to_string_lossy().to_string();
            if let Ok(files) = std::fs::read_dir(cat_entry.path()) {
                for file in files.flatten() {
                    let p = file.path();
                    if p.extension().and_then(|e| e.to_str()) != Some("md") {
                        continue;
                    }
                    let slug = p
                        .file_stem()
                        .and_then(|s| s.to_str())
                        .unwrap_or("note")
                        .to_string();
                    let content = std::fs::read_to_string(&p).unwrap_or_default();
                    if content.trim().is_empty() {
                        continue;
                    }
                    wiki_notes_reindexed += 1;
                    let rel_path = format!("01_wiki/{}/{}.md", category, slug);
                    let title = content
                        .lines()
                        .find_map(|line| {
                            line.strip_prefix("title:")
                                .map(|rest| rest.trim().trim_matches('"').to_string())
                        })
                        .unwrap_or_else(|| slug.clone());
                    let _ = engine.upsert_graph_entity(
                        &slug,
                        &title,
                        &category,
                        &rel_path,
                        &content.chars().take(240).collect::<String>(),
                    );
                    all_docs.push(HybridBatchDoc {
                        doc_id: slug,
                        title,
                        body: content,
                        source_path: rel_path,
                        page: Some(1),
                        embedding: None,
                    });
                }
            }
        }
    }

    let embed_inputs: Vec<String> = all_docs
        .iter()
        .map(|d| d.body.chars().take(1200).collect::<String>())
        .collect();
    let (embs, embed_model, embeddings_online) =
        compute_batch_embeddings(&state.workspaces_root, &embed_inputs).await;
    let mut embeddings_computed = 0usize;
    for (doc, emb) in all_docs.iter_mut().zip(embs) {
        if emb.is_some() {
            embeddings_computed += 1;
        }
        doc.embedding = emb;
    }

    let chunks_indexed = engine
        .index_documents_batch(&all_docs, &embed_model)
        .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;

    Ok(Json(ReindexResponse {
        ok: true,
        sources_reindexed,
        wiki_notes_reindexed,
        chunks_indexed,
        embeddings_computed,
        embeddings_online,
    }))
}

async fn list_models_handler(
    State(state): State<Arc<AppState>>,
    Query(params): Query<HashMap<String, String>>,
) -> Json<Vec<String>> {
    let mut models = Vec::new();
    let providers = ConfigRegistry::load_global_providers(&state.workspaces_root);
    let default_base = providers.llamacpp.base_url.clone();
    let default_trimmed = default_base.trim().trim_end_matches('/');
    let normalized_default = if default_trimmed.is_empty() {
        "http://127.0.0.1:8080/v1".to_string()
    } else if default_trimmed.ends_with("/v1") {
        default_trimmed.to_string()
    } else {
        format!("{}/v1", default_trimmed)
    };

    let requested_base = params
        .get("base_url")
        .map(|s| s.trim().trim_end_matches('/').to_string())
        .filter(|s| s.starts_with("http://127.0.0.1") || s.starts_with("http://localhost"))
        .map(|s| {
            if s.ends_with("/v1") {
                s
            } else {
                format!("{}/v1", s)
            }
        })
        .unwrap_or(normalized_default);
    let models_url = format!("{}/models", requested_base);

    if let Ok(client) = reqwest::Client::builder()
        .timeout(std::time::Duration::from_millis(1200))
        .build()
    {
        if let Ok(resp) = client.get(&models_url).send().await {
            if let Ok(v) = resp.json::<serde_json::Value>().await {
                if let Some(arr) = v["data"].as_array() {
                    for m in arr {
                        if let Some(id) = m["id"].as_str() {
                            models.push(id.to_string());
                        }
                    }
                }
            }
        }
    }
    if models.is_empty() {
        let props = SouffleurClient::new(true)
            .probe_llamacpp_props(&requested_base)
            .await;
        if let Some(mid) = props.model_id {
            models.push(mid);
        }
    }

    // 2. Scanner ./llm/models/*.gguf locaux sur disque (hors modèles d'embeddings)
    let llm_dir = PathBuf::from("llm/models");
    if let Ok(entries) = std::fs::read_dir(&llm_dir) {
        let mut gguf_names: Vec<String> = entries
            .flatten()
            .filter_map(|e| {
                let p = e.path();
                if p.is_file()
                    && p.extension()
                        .and_then(|x| x.to_str())
                        .map(|x| x.eq_ignore_ascii_case("gguf"))
                        .unwrap_or(false)
                {
                    p.file_name().and_then(|s| s.to_str()).map(str::to_string)
                } else {
                    None
                }
            })
            .filter(|name| {
                let low = name.to_lowercase();
                !low.contains("bge") && !low.contains("embed")
            })
            .collect();
        gguf_names.sort();
        for fname in gguf_names {
            let already_loaded = models.iter().any(|existing| {
                existing.eq_ignore_ascii_case(&fname)
                    || existing.to_lowercase().ends_with(&fname.to_lowercase())
            });
            if !already_loaded {
                models.push(format!("local_gguf:{}", fname));
            }
        }
    }

    // 3. Sonder dynamiquement les fournisseurs Cloud configurés (clé API renseignée dans Paramètres)
    let gemini_key = providers
        .gemini
        .api_key
        .as_deref()
        .map(str::trim)
        .filter(|k| !k.is_empty())
        .map(str::to_string);
    let openrouter_key = providers
        .openrouter
        .api_key
        .as_deref()
        .map(str::trim)
        .filter(|k| !k.is_empty())
        .map(str::to_string);

    if gemini_key.is_some() || openrouter_key.is_some() {
        let http = reqwest::Client::builder()
            .timeout(std::time::Duration::from_secs(10))
            .build()
            .ok();

        let gemini_base = {
            let raw = providers.gemini.base_url.trim().trim_end_matches('/');
            if raw.is_empty() {
                "https://generativelanguage.googleapis.com/v1beta/openai".to_string()
            } else if raw.ends_with("/v1beta") {
                format!("{}/openai", raw)
            } else {
                raw.to_string()
            }
        };
        let openrouter_base = {
            let raw = providers.openrouter.base_url.trim().trim_end_matches('/');
            if raw.is_empty() {
                "https://openrouter.ai/api/v1".to_string()
            } else {
                raw.to_string()
            }
        };

        let probe_gemini = async {
            let Some(key) = gemini_key.as_deref() else {
                return Vec::new();
            };
            if let Some(client) = &http {
                let url = format!("{}/models", gemini_base);
                if let Ok(resp) = client.get(&url).bearer_auth(key).send().await {
                    if resp.status().is_success() {
                        if let Ok(v) = resp.json::<serde_json::Value>().await {
                            if let Some(arr) = v["data"].as_array() {
                                let mut ids: Vec<String> = arr
                                    .iter()
                                    .filter_map(|m| m["id"].as_str())
                                    .map(|id| id.strip_prefix("models/").unwrap_or(id).to_string())
                                    .filter(|id| {
                                        let low = id.to_ascii_lowercase();
                                        low.starts_with("gemini-")
                                            && !low.contains("embed")
                                            && !low.contains("imagen")
                                            && !low.contains("veo")
                                            && !low.contains("aqa")
                                            && !low.contains("tts")
                                            && !low.contains("image")
                                            && !low.contains("audio")
                                            && !low.contains("live")
                                            && !low.contains("transcribe")
                                            && !low.contains("translate")
                                            && !low.contains("computer-use")
                                            && !low.contains("robotics")
                                            && !low.contains("customtools")
                                    })
                                    .collect();
                                ids.sort();
                                ids.dedup();
                                if !ids.is_empty() {
                                    return ids
                                        .into_iter()
                                        .take(20)
                                        .map(|id| format!("gemini:{}", id))
                                        .collect();
                                }
                            }
                        }
                    }
                }
            }
            vec![
                "gemini:gemini-2.5-flash".to_string(),
                "gemini:gemini-2.5-pro".to_string(),
            ]
        };

        let probe_openrouter = async {
            let Some(key) = openrouter_key.as_deref() else {
                return Vec::new();
            };
            if let Some(client) = &http {
                // Prefer /models/user (respects user's OpenRouter provider/account filters), fallback to /models
                let user_url = format!("{}/models/user", openrouter_base);
                let public_url = format!("{}/models", openrouter_base);
                let resp_opt = match client.get(&user_url).bearer_auth(key).send().await {
                    Ok(r) if r.status().is_success() => Some(r),
                    other => {
                        if let Ok(r) = other {
                            tracing::debug!(status = %r.status(), "OpenRouter /models/user unavailable, falling back to /models");
                        }
                        match client.get(&public_url).bearer_auth(key).send().await {
                            Ok(r) if r.status().is_success() => Some(r),
                            Ok(r) => {
                                tracing::warn!(status = %r.status(), "OpenRouter /models returned error");
                                None
                            }
                            Err(e) => {
                                tracing::warn!(error = %e, "OpenRouter /models request failed");
                                None
                            }
                        }
                    }
                };
                if let Some(resp) = resp_opt {
                    if let Ok(v) = resp.json::<serde_json::Value>().await {
                        if let Some(arr) = v["data"].as_array() {
                            let allowed_prefixes = [
                                "google/",
                                "anthropic/",
                                "openai/",
                                "deepseek/",
                                "mistralai/",
                                "meta-llama/",
                                "qwen/",
                            ];
                            let mut per_provider: std::collections::BTreeMap<
                                &str,
                                Vec<(bool, String)>,
                            > = std::collections::BTreeMap::new();

                            for m in arr {
                                let Some(id) = m["id"].as_str() else {
                                    continue;
                                };
                                let low = id.to_ascii_lowercase();
                                let Some(&prefix) =
                                    allowed_prefixes.iter().find(|p| low.starts_with(**p))
                                else {
                                    continue;
                                };
                                if low.ends_with(":batch")
                                    || low.contains("-image")
                                    || low.contains("image-")
                                    || low.contains("-audio")
                                    || low.contains("-tts")
                                    || low.contains("embed")
                                    || low.contains("whisper")
                                    || low.contains("moderation")
                                    || low.contains("customtools")
                                {
                                    continue;
                                }
                                if let Some(mods) =
                                    m["architecture"]["output_modalities"].as_array()
                                {
                                    let has_text = mods.iter().any(|x| x.as_str() == Some("text"));
                                    if !has_text {
                                        continue;
                                    }
                                }
                                let is_free = low.ends_with(":free")
                                    || m["pricing"]["prompt"]
                                        .as_str()
                                        .and_then(|s| s.parse::<f64>().ok())
                                        .map(|p| p == 0.0)
                                        .unwrap_or(false);
                                per_provider
                                    .entry(prefix)
                                    .or_default()
                                    .push((is_free, id.to_string()));
                            }

                            let mut selected: Vec<String> = Vec::new();
                            for (_, mut list) in per_provider {
                                list.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| b.1.cmp(&a.1)));
                                list.dedup_by(|a, b| a.1 == b.1);
                                for (_, id) in list.into_iter().take(8) {
                                    selected.push(format!("openrouter:{}", id));
                                }
                            }
                            if !selected.is_empty() {
                                return selected;
                            }
                        }
                    }
                }
            }
            vec![
                "openrouter:anthropic/claude-sonnet-4.5".to_string(),
                "openrouter:openai/gpt-4o-mini".to_string(),
            ]
        };

        let (mut gem_models, mut or_models) = tokio::join!(probe_gemini, probe_openrouter);
        models.append(&mut gem_models);
        models.append(&mut or_models);
    }

    Json(models)
}

async fn list_mcp_tools_handler() -> Json<Vec<McpToolSpec>> {
    Json(McpRegistry::list_all_tools())
}

// ============================================================================
// SERVER BOOTSTRAP & REFERENCE THEATERS SEEDING
// ============================================================================

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "info,dramatis_server=debug".into()),
        )
        .init();

    let workspaces_root = PathBuf::from("./workspaces");
    std::fs::create_dir_all(&workspaces_root)?;

    let state = Arc::new(AppState { workspaces_root });

    let app = Router::new()
        .route("/health", get(health_handler))
        .route("/api/mcp/tools", get(list_mcp_tools_handler))
        // Module 1 : Theaters, Snapshots, Chronos & Exports
        .route(
            "/api/theaters",
            post(create_theater_handler).get(list_theaters_handler),
        )
        .route(
            "/api/theaters/{id}",
            get(get_theater_handler)
                .put(update_theater_handler)
                .delete(delete_theater_handler),
        )
        .route(
            "/api/theaters/{id}/snapshots",
            get(list_snapshots_handler).post(create_snapshot_handler),
        )
        .route(
            "/api/theaters/{id}/snapshots/rollback",
            post(rollback_snapshot_handler),
        )
        .route(
            "/api/theaters/{id}/signal-sheet",
            get(get_theater_signals_handler),
        )
        .route(
            "/api/theaters/{id}/signal-sheet/generate-summary",
            post(generate_theater_summary_handler),
        )
        .route(
            "/api/theaters/{id}/signal-sheet/presentation",
            axum::routing::put(update_theater_presentation_handler),
        )
        .route(
            "/api/theaters/{id}/hero-image",
            get(get_theater_hero_image_handler),
        )
        .route(
            "/api/theaters/{id}/sources",
            get(list_sources_handler).post(upload_source_file_handler),
        )
        .route(
            "/api/theaters/{id}/sources/content",
            get(get_source_content_handler),
        )
        .route(
            "/api/theaters/{id}/sources/{file_name}",
            axum::routing::delete(delete_source_file_handler),
        )
        .route(
            "/api/theaters/{id}/sources/{file_name}/tags",
            axum::routing::put(update_source_file_tags_handler),
        )
        .route(
            "/api/theaters/{id}/sources/raw/{file_name}",
            get(get_source_raw_file_handler),
        )
        .route(
            "/api/theaters/{id}/sources/thumbnail/{file_name}",
            get(get_source_thumbnail_handler),
        )
        .route(
            "/api/theaters/{id}/source-tags",
            get(list_source_tags_handler).post(upsert_custom_source_tag_handler),
        )
        .route(
            "/api/theaters/{id}/source-tags/{tag_id}",
            axum::routing::delete(delete_custom_source_tag_handler),
        )
        .route(
            "/api/theaters/{id}/chronos/advance",
            post(advance_chronos_handler),
        )
        .route("/api/export/handout", post(export_handout_handler))
        // Module 2 & 3 : Ingest, Wiki, Hybrid RAG, Archivist & Chronicler
        .route(
            "/api/theaters/{id}/ingest/markdown",
            post(ingest_markdown_handler),
        )
        .route(
            "/api/theaters/{id}/ingest/reconcile",
            post(reconcile_tables_handler),
        )
        .route("/api/theaters/{id}/reindex", post(reindex_theater_handler))
        .route(
            "/api/theaters/{id}/import-status",
            get(get_import_status_handler),
        )
        .route(
            "/api/theaters/{id}/wiki",
            get(list_wiki_notes_handler).patch(patch_wiki_section_handler),
        )
        .route(
            "/api/theaters/{id}/wiki/{category}/{slug}",
            axum::routing::delete(delete_wiki_note_handler),
        )
        .route("/api/theaters/{id}/rag/search", post(search_hybrid_handler))
        .route(
            "/api/theaters/{id}/agents/archivist",
            post(archivist_query_handler),
        )
        .route("/api/llm/models", get(list_models_handler))
        .route(
            "/api/theaters/{id}/mysteries",
            get(get_mysteries_board_handler),
        )
        .route(
            "/api/theaters/{id}/chronicler/debrief",
            post(ingest_debrief_handler),
        )
        // Module 4 : Machina, Dice, Rhai-SQL & Monte-Carlo
        .route("/api/machina/roll/standard", post(roll_standard_handler))
        .route("/api/machina/roll/shadowrun", post(roll_shadowrun_handler))
        .route(
            "/api/machina/roll/ars-magica",
            post(roll_ars_magica_handler),
        )
        .route(
            "/api/machina/roll/expression",
            post(roll_expression_handler),
        )
        .route(
            "/api/machina/simulate/standard",
            post(simulate_standard_handler),
        )
        .route(
            "/api/machina/simulate/shadowrun",
            post(simulate_shadowrun_handler),
        )
        .route(
            "/api/machina/tactical-edge",
            post(evaluate_tactical_edge_handler),
        )
        .route(
            "/api/theaters/{id}/machina/eval",
            post(evaluate_rhai_handler),
        )
        .route(
            "/api/theaters/{id}/machina/schema",
            get(get_system_schema_handler),
        )
        .route(
            "/api/theaters/{id}/machina/tables",
            get(list_sql_tables_handler),
        )
        // Module 5 : PersonaForge, Creation, Artificer, Alliances & Ledger
        .route(
            "/api/theaters/{id}/personae",
            post(create_persona_handler).get(list_personae_handler),
        )
        .route(
            "/api/theaters/{id}/personae/{persona_id}",
            axum::routing::put(update_persona_handler).delete(delete_persona_handler),
        )
        .route(
            "/api/theaters/{id}/personae/{persona_id}/markdown",
            get(get_persona_markdown_handler),
        )
        .route("/api/sheet-schemas", get(list_sheet_schemas_handler))
        .route(
            "/api/theaters/{id}/sheet-schema",
            get(get_theater_sheet_schema_handler),
        )
        .route(
            "/api/theaters/{id}/personae/scan-source",
            post(scan_source_personae_handler),
        )
        .route(
            "/api/theaters/{id}/personae/extract-one",
            post(extract_one_persona_handler),
        )
        .route(
            "/api/persona/validate/sr6",
            post(validate_sr6_creation_handler),
        )
        .route(
            "/api/persona/validate/ars-magica",
            post(validate_ars_creation_handler),
        )
        .route("/api/persona/artificer", post(evaluate_artificer_handler))
        .route("/api/theaters/{id}/alliance", get(get_alliance_handler))
        .route(
            "/api/theaters/{id}/downtime/resolve",
            post(resolve_downtime_handler),
        )
        .route("/api/theaters/{id}/ledger", get(get_party_ledger_handler))
        // Module 6 : StageManager, Channels, Interception & Event Logs
        .route(
            "/api/stage/scene/default",
            get(get_default_scene_topology_handler),
        )
        .route(
            "/api/stage/channels/filter",
            post(filter_stage_message_handler),
        )
        .route(
            "/api/stage/interception",
            post(evaluate_interception_handler),
        )
        .route(
            "/api/theaters/{id}/stage/resolve",
            post(stage_resolve_intention_handler),
        )
        .route(
            "/api/theaters/{id}/stage/logs",
            get(list_session_logs_handler),
        )
        .route(
            "/api/theaters/{id}/stage/rewind",
            post(rewind_stage_handler),
        )
        .merge(orchestrator_routes::router())
        .merge(users_routes::router())
        .fallback(static_handler)
        .layer(DefaultBodyLimit::max(512 * 1024 * 1024)) // 512 MB max upload (supports large RPG PDFs in base64)
        .layer(CorsLayer::permissive())
        .layer(TraceLayer::new_for_http())
        .with_state(state);

    let addr = SocketAddr::from(([127, 0, 0, 1], 4780));
    info!(
        "🎭 Dramatis Daemon (dramatisd) v2.1.0 listening on http://{}",
        addr
    );

    let listener = tokio::net::TcpListener::bind(addr).await?;
    axum::serve(listener, app).await?;

    Ok(())
}

async fn static_handler(uri: Uri) -> impl IntoResponse {
    let mut path = uri.path().trim_start_matches('/').to_string();

    if path.is_empty() {
        path = "index.html".to_string();
    }

    match Asset::get(&path) {
        Some(content) => {
            let mime = mime_guess::from_path(&path).first_or_octet_stream();
            ([(header::CONTENT_TYPE, mime.as_ref())], content.data).into_response()
        }
        None => match Asset::get("index.html") {
            Some(content) => (
                [(header::CONTENT_TYPE, "text/html; charset=utf-8")],
                content.data,
            )
                .into_response(),
            None => (StatusCode::NOT_FOUND, "Not Found").into_response(),
        },
    }
}

async fn health_handler() -> impl IntoResponse {
    Json(HealthResponse {
        status: "healthy",
        version: "2.1.0",
        product: "Dramatis (The Agentic Tabletop RPG Harness)",
    })
}

#[derive(Serialize)]
pub struct TheaterSummary {
    pub theater_id: String,
    pub name: String,
    pub system_preset: String,
    pub description: String,
    pub sources_count: usize,
    pub wiki_count: usize,
    pub personae_count: usize,
    pub last_modified: Option<String>,
    pub icon_emoji: String,
}

fn pick_theater_icon(name: &str, system: &str) -> String {
    let lower = format!("{} {}", name, system).to_lowercase();
    if lower.contains("magica") || lower.contains("hermes") || lower.contains("ars") {
        "📖".to_string()
    } else if lower.contains("shadowrun") || lower.contains("cyber") || lower.contains("matrix") {
        "🌃".to_string()
    } else if lower.contains("d&d") || lower.contains("dragon") || lower.contains("donjon") {
        "🐉".to_string()
    } else if lower.contains("cthulhu") || lower.contains("horror") || lower.contains("malediction")
    {
        "👻".to_string()
    } else if lower.contains("vampire") || lower.contains("strahd") || lower.contains("blood") {
        "🧛".to_string()
    } else if lower.contains("space")
        || lower.contains("sci-fi")
        || lower.contains("star")
        || lower.contains("aer")
    {
        "✈️".to_string()
    } else if lower.contains("health") || lower.contains("soin") || lower.contains("medical") {
        "🏥".to_string()
    } else if lower.contains("fire") || lower.contains("pompier") || lower.contains("emergency") {
        "🚒".to_string()
    } else if lower.contains("combat") || lower.contains("sword") || lower.contains("epée") {
        "⚔️".to_string()
    } else if lower.contains("secret") || lower.contains("cle") || lower.contains("key") {
        "🔑".to_string()
    } else {
        "🎲".to_string()
    }
}

async fn list_theaters_handler(
    State(state): State<Arc<AppState>>,
) -> Result<Json<Vec<TheaterSummary>>, StatusCode> {
    let mut list = Vec::new();
    let entries =
        std::fs::read_dir(&state.workspaces_root).map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    for entry in entries.flatten() {
        if let Ok(file_type) = entry.file_type() {
            if file_type.is_dir() {
                let name = entry.file_name().to_string_lossy().to_string();
                if name.ends_with(".dramatis") {
                    let dir_path = entry.path();
                    let ws = TheaterWorkspace::open(&dir_path).ok();
                    let display_name = ws
                        .as_ref()
                        .map(|w| w.manifest.name.clone())
                        .unwrap_or_else(|| name.trim_end_matches(".dramatis").to_string());
                    let system = ws
                        .as_ref()
                        .map(|w| w.manifest.system_id.clone())
                        .unwrap_or_else(|| "Standard".to_string());
                    let description = ws
                        .as_ref()
                        .map(|w| w.manifest.description.clone())
                        .unwrap_or_default();

                    let sources_count = std::fs::read_dir(dir_path.join("00_sources"))
                        .map(|r| {
                            r.flatten()
                                .filter(|e| {
                                    e.path().is_file()
                                        && !e.file_name().to_string_lossy().starts_with('.')
                                })
                                .count()
                        })
                        .unwrap_or(0);

                    let resolved_system = detect_theater_system(&dir_path, &system, sources_count);

                    let cached_desc = std::fs::read_to_string(game_summary_cache_path(&dir_path))
                        .ok()
                        .and_then(|raw| serde_json::from_str::<CachedGameSummary>(&raw).ok())
                        .map(|c| c.summary.trim().to_string())
                        .filter(|s| !s.is_empty());
                    let effective_description = cached_desc.unwrap_or(description);

                    let mut wiki_count = 0;
                    if let Ok(cats) = std::fs::read_dir(dir_path.join("01_wiki")) {
                        for cat in cats.flatten() {
                            if cat.path().is_dir() {
                                if let Ok(sub) = std::fs::read_dir(cat.path()) {
                                    wiki_count += sub
                                        .flatten()
                                        .filter(|f| {
                                            f.path().extension().and_then(|e| e.to_str())
                                                == Some("md")
                                        })
                                        .count();
                                }
                            }
                        }
                    }

                    let personae_count = std::fs::read_dir(dir_path.join("03_personae"))
                        .map(|r| {
                            r.flatten()
                                .filter(|e| {
                                    e.file_name().to_string_lossy().ends_with(".persona.json")
                                })
                                .count()
                        })
                        .unwrap_or(0);

                    let last_modified =
                        entry
                            .metadata()
                            .ok()
                            .and_then(|m| m.modified().ok())
                            .map(|t| {
                                let dt: chrono::DateTime<chrono::Utc> = t.into();
                                dt.format("%d %b %Y").to_string()
                            });

                    let icon_emoji = pick_theater_icon(&display_name, &resolved_system);

                    list.push(TheaterSummary {
                        theater_id: name,
                        name: display_name,
                        system_preset: resolved_system,
                        description: effective_description,
                        sources_count,
                        wiki_count,
                        personae_count,
                        last_modified,
                        icon_emoji,
                    });
                }
            }
        }
    }
    list.sort_by_key(|a| a.name.to_lowercase());

    Ok(Json(list))
}

async fn create_theater_handler(
    State(state): State<Arc<AppState>>,
    Json(payload): Json<CreateTheaterRequest>,
) -> Result<Json<TheaterManifest>, StatusCode> {
    let dir_name = normalize_theater_dir(&payload.id);
    let theater_path = state.workspaces_root.join(&dir_name);
    let manifest = payload.manifest.unwrap_or_default();

    TheaterWorkspace::create_new(&theater_path, manifest.clone())
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    Ok(Json(manifest))
}

async fn get_theater_handler(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
) -> Result<Json<TheaterManifest>, StatusCode> {
    let theater_path = state.workspaces_root.join(normalize_theater_dir(&id));
    let ws = TheaterWorkspace::open(theater_path).map_err(|_| StatusCode::NOT_FOUND)?;

    Ok(Json(ws.manifest))
}

#[derive(Deserialize)]
pub struct UpdateTheaterRequest {
    pub name: Option<String>,
    pub description: Option<String>,
    pub system_id: Option<String>,
    pub privacy_mode: Option<String>,
    pub agent_routing: Option<HashMap<String, String>>,
}

async fn update_theater_handler(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
    Json(payload): Json<UpdateTheaterRequest>,
) -> Result<Json<TheaterManifest>, StatusCode> {
    let theater_path = state.workspaces_root.join(normalize_theater_dir(&id));
    let mut ws = TheaterWorkspace::open(&theater_path).map_err(|_| StatusCode::NOT_FOUND)?;

    if let Some(name) = payload.name {
        ws.manifest.name = name;
    }
    if let Some(desc) = payload.description {
        ws.manifest.description = desc;
    }
    if let Some(sys) = payload.system_id {
        ws.manifest.system_id = sys;
    }
    if let Some(priv_mode) = payload.privacy_mode {
        ws.manifest.privacy_mode = Some(priv_mode);
    }
    if let Some(routing) = payload.agent_routing {
        ws.manifest.agent_routing = Some(routing);
    }

    let yaml =
        serde_yaml::to_string(&ws.manifest).map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    std::fs::write(theater_path.join("theater.yaml"), yaml)
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    Ok(Json(ws.manifest))
}

async fn delete_theater_handler(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
) -> Result<StatusCode, StatusCode> {
    let theater_path = state.workspaces_root.join(normalize_theater_dir(&id));
    if !theater_path.exists() {
        return Err(StatusCode::NOT_FOUND);
    }

    std::fs::remove_dir_all(theater_path).map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    Ok(StatusCode::NO_CONTENT)
}
