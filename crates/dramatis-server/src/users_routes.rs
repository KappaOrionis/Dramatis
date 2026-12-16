use axum::{
    extract::{Path, Query, State},
    http::StatusCode,
    routing::{get, patch, put},
    Json, Router,
};
use serde::{Deserialize, Serialize};
use std::sync::Arc;

use dramatis_core::{UserPreferences, UserProfile, UserRole, UserStore, UserStoreError};
use dramatis_rag::{ArchivistConversation, ArchivistHistoryStore, ArchivistMessageRecord};

use crate::{normalize_theater_dir, AppState};

#[derive(Deserialize)]
pub struct CreateUserPayload {
    #[serde(default)]
    pub username: String,
    pub display_name: String,
    #[serde(default)]
    pub avatar_color: Option<String>,
    #[serde(default)]
    pub default_role: UserRole,
}

#[derive(Deserialize)]
pub struct UpdateUserPayload {
    #[serde(default)]
    pub display_name: Option<String>,
    #[serde(default)]
    pub avatar_color: Option<String>,
    #[serde(default)]
    pub default_role: Option<UserRole>,
}

#[derive(Deserialize)]
pub struct SetMemberRolePayload {
    pub role: UserRole,
}

#[derive(Serialize)]
pub struct TheaterMemberDto {
    pub user: UserProfile,
    pub theater_role: UserRole,
}

#[derive(Deserialize)]
pub struct UserFilterQuery {
    pub user_id: Option<String>,
}

#[derive(Deserialize)]
pub struct CreateConversationPayload {
    #[serde(default = "default_user_id")]
    pub user_id: String,
    #[serde(default)]
    pub title: String,
}

fn default_user_id() -> String {
    "default_gm".to_string()
}

#[derive(Deserialize)]
pub struct UpdateConversationPayload {
    #[serde(default)]
    pub title: Option<String>,
    #[serde(default)]
    pub pinned: Option<bool>,
}

pub fn router() -> Router<Arc<AppState>> {
    Router::new()
        .route(
            "/api/users",
            get(list_users_handler).post(create_user_handler),
        )
        .route(
            "/api/users/{user_id}",
            put(update_user_handler).delete(delete_user_handler),
        )
        .route(
            "/api/users/{user_id}/preferences",
            get(get_preferences_handler).put(update_preferences_handler),
        )
        .route(
            "/api/theaters/{id}/members",
            get(list_theater_members_handler),
        )
        .route(
            "/api/theaters/{id}/members/{user_id}",
            put(set_theater_member_role_handler),
        )
        .route(
            "/api/theaters/{id}/archivist/conversations",
            get(list_conversations_handler).post(create_conversation_handler),
        )
        .route(
            "/api/theaters/{id}/archivist/conversations/{conv_id}",
            patch(update_conversation_handler).delete(delete_conversation_handler),
        )
        .route(
            "/api/theaters/{id}/archivist/conversations/{conv_id}/messages",
            get(list_conversation_messages_handler),
        )
}

fn map_user_err(err: UserStoreError) -> (StatusCode, String) {
    match err {
        UserStoreError::NotFound(m) => (StatusCode::NOT_FOUND, m),
        UserStoreError::Invalid(m) => (StatusCode::BAD_REQUEST, m),
        other => (StatusCode::INTERNAL_SERVER_ERROR, other.to_string()),
    }
}

async fn list_users_handler(
    State(state): State<Arc<AppState>>,
) -> Result<Json<Vec<UserProfile>>, (StatusCode, String)> {
    let store = UserStore::open_or_create(&state.workspaces_root).map_err(map_user_err)?;
    store.list_users().map(Json).map_err(map_user_err)
}

async fn create_user_handler(
    State(state): State<Arc<AppState>>,
    Json(payload): Json<CreateUserPayload>,
) -> Result<Json<UserProfile>, (StatusCode, String)> {
    let store = UserStore::open_or_create(&state.workspaces_root).map_err(map_user_err)?;
    store
        .create_user(
            &payload.username,
            &payload.display_name,
            payload.avatar_color.as_deref(),
            payload.default_role,
        )
        .map(Json)
        .map_err(map_user_err)
}

async fn update_user_handler(
    State(state): State<Arc<AppState>>,
    Path(user_id): Path<String>,
    Json(payload): Json<UpdateUserPayload>,
) -> Result<Json<UserProfile>, (StatusCode, String)> {
    let store = UserStore::open_or_create(&state.workspaces_root).map_err(map_user_err)?;
    store
        .update_user(
            &user_id,
            payload.display_name.as_deref(),
            payload.avatar_color.as_deref(),
            payload.default_role,
        )
        .map(Json)
        .map_err(map_user_err)
}

async fn delete_user_handler(
    State(state): State<Arc<AppState>>,
    Path(user_id): Path<String>,
) -> Result<StatusCode, (StatusCode, String)> {
    let store = UserStore::open_or_create(&state.workspaces_root).map_err(map_user_err)?;
    store
        .delete_user(&user_id)
        .map(|_| StatusCode::NO_CONTENT)
        .map_err(map_user_err)
}

async fn get_preferences_handler(
    State(state): State<Arc<AppState>>,
    Path(user_id): Path<String>,
) -> Result<Json<UserPreferences>, (StatusCode, String)> {
    let store = UserStore::open_or_create(&state.workspaces_root).map_err(map_user_err)?;
    store
        .get_preferences(&user_id)
        .map(Json)
        .map_err(map_user_err)
}

async fn update_preferences_handler(
    State(state): State<Arc<AppState>>,
    Path(user_id): Path<String>,
    Json(payload): Json<UserPreferences>,
) -> Result<Json<UserPreferences>, (StatusCode, String)> {
    let store = UserStore::open_or_create(&state.workspaces_root).map_err(map_user_err)?;
    store
        .save_preferences(&user_id, &payload)
        .map(Json)
        .map_err(map_user_err)
}

async fn list_theater_members_handler(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
) -> Result<Json<Vec<TheaterMemberDto>>, (StatusCode, String)> {
    let store = UserStore::open_or_create(&state.workspaces_root).map_err(map_user_err)?;
    let theater_dir = normalize_theater_dir(&id);
    let members = store
        .list_theater_members(&theater_dir)
        .map_err(map_user_err)?;
    Ok(Json(
        members
            .into_iter()
            .map(|(user, theater_role)| TheaterMemberDto { user, theater_role })
            .collect(),
    ))
}

async fn set_theater_member_role_handler(
    State(state): State<Arc<AppState>>,
    Path((id, user_id)): Path<(String, String)>,
    Json(payload): Json<SetMemberRolePayload>,
) -> Result<Json<TheaterMemberDto>, (StatusCode, String)> {
    let store = UserStore::open_or_create(&state.workspaces_root).map_err(map_user_err)?;
    let theater_dir = normalize_theater_dir(&id);
    store
        .set_theater_role(&user_id, &theater_dir, payload.role)
        .map_err(map_user_err)?;
    let user = store
        .get_user(&user_id)
        .map_err(map_user_err)?
        .ok_or((StatusCode::NOT_FOUND, user_id))?;
    Ok(Json(TheaterMemberDto {
        user,
        theater_role: payload.role,
    }))
}

async fn list_conversations_handler(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
    Query(q): Query<UserFilterQuery>,
) -> Result<Json<Vec<ArchivistConversation>>, (StatusCode, String)> {
    let theater_path = state.workspaces_root.join(normalize_theater_dir(&id));
    let store = ArchivistHistoryStore::open_or_create(&theater_path)
        .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;
    store
        .list_conversations(q.user_id.as_deref())
        .map(Json)
        .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))
}

async fn create_conversation_handler(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
    Json(payload): Json<CreateConversationPayload>,
) -> Result<Json<ArchivistConversation>, (StatusCode, String)> {
    let theater_path = state.workspaces_root.join(normalize_theater_dir(&id));
    let store = ArchivistHistoryStore::open_or_create(&theater_path)
        .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;
    store
        .create_conversation(&payload.user_id, &payload.title)
        .map(Json)
        .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))
}

async fn update_conversation_handler(
    State(state): State<Arc<AppState>>,
    Path((id, conv_id)): Path<(String, String)>,
    Json(payload): Json<UpdateConversationPayload>,
) -> Result<Json<ArchivistConversation>, (StatusCode, String)> {
    let theater_path = state.workspaces_root.join(normalize_theater_dir(&id));
    let store = ArchivistHistoryStore::open_or_create(&theater_path)
        .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;
    store
        .update_conversation(&conv_id, payload.title.as_deref(), payload.pinned)
        .map(Json)
        .map_err(|e| (StatusCode::NOT_FOUND, e.to_string()))
}

async fn delete_conversation_handler(
    State(state): State<Arc<AppState>>,
    Path((id, conv_id)): Path<(String, String)>,
) -> Result<StatusCode, (StatusCode, String)> {
    let theater_path = state.workspaces_root.join(normalize_theater_dir(&id));
    let store = ArchivistHistoryStore::open_or_create(&theater_path)
        .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;
    store
        .delete_conversation(&conv_id)
        .map(|_| StatusCode::NO_CONTENT)
        .map_err(|e| (StatusCode::NOT_FOUND, e.to_string()))
}

async fn list_conversation_messages_handler(
    State(state): State<Arc<AppState>>,
    Path((id, conv_id)): Path<(String, String)>,
) -> Result<Json<Vec<ArchivistMessageRecord>>, (StatusCode, String)> {
    let theater_path = state.workspaces_root.join(normalize_theater_dir(&id));
    let store = ArchivistHistoryStore::open_or_create(&theater_path)
        .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;
    store
        .list_messages(&conv_id)
        .map(Json)
        .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))
}
