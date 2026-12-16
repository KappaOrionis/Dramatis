use std::path::{Path, PathBuf};

use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use thiserror::Error;
use uuid::Uuid;

use crate::acl::Role;

#[derive(Error, Debug)]
pub enum UserStoreError {
    #[error("SQLite error: {0}")]
    Sqlite(#[from] rusqlite::Error),
    #[error("JSON error: {0}")]
    Json(#[from] serde_json::Error),
    #[error("IO error: {0}")]
    Io(#[from] std::io::Error),
    #[error("Invalid user operation: {0}")]
    Invalid(String),
    #[error("User not found: {0}")]
    NotFound(String),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum UserRole {
    #[default]
    Gm,
    CoGm,
    Player,
    Observer,
}

impl UserRole {
    pub fn as_str(&self) -> &'static str {
        match self {
            UserRole::Gm => "gm",
            UserRole::CoGm => "co_gm",
            UserRole::Player => "player",
            UserRole::Observer => "observer",
        }
    }

    pub fn from_db(raw: &str) -> Self {
        match raw.trim().to_ascii_lowercase().as_str() {
            "co_gm" | "cogm" => UserRole::CoGm,
            "player" => UserRole::Player,
            "observer" => UserRole::Observer,
            _ => UserRole::Gm,
        }
    }

    pub fn to_epistemic_role(&self) -> Role {
        match self {
            UserRole::Gm | UserRole::CoGm => Role::Gm,
            UserRole::Player | UserRole::Observer => Role::Player,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UserProfile {
    pub user_id: String,
    pub username: String,
    pub display_name: String,
    pub avatar_color: String,
    pub default_role: UserRole,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TheaterMembership {
    pub user_id: String,
    pub theater_id: String,
    pub role: UserRole,
}

fn default_archivist_deep_mode() -> bool {
    true
}

fn default_archivist_reasoning_mode() -> String {
    "deep".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct UserPreferences {
    pub ui_locale: String,
    pub sidebar_collapsed: bool,
    pub pinned_theater_id: Option<String>,
    pub active_theater_id: Option<String>,
    pub wiki_default_view: String,
    pub archivist_default_model: String,
    #[serde(default = "default_archivist_deep_mode")]
    pub archivist_deep_mode: bool,
    #[serde(default = "default_archivist_reasoning_mode")]
    pub archivist_reasoning_mode: String,
    pub archivist_history_turns: usize,
    pub audio_enabled: bool,
}

impl Default for UserPreferences {
    fn default() -> Self {
        Self {
            ui_locale: "fr".to_string(),
            sidebar_collapsed: false,
            pinned_theater_id: None,
            active_theater_id: None,
            wiki_default_view: "editor".to_string(),
            archivist_default_model: String::new(),
            archivist_deep_mode: true,
            archivist_reasoning_mode: "deep".to_string(),
            archivist_history_turns: 4,
            audio_enabled: true,
        }
    }
}

/// Evaluates combined RBAC + ABAC permissions according to `docs/SECURITY_RBAC_ABAC.md`.
pub fn evaluate_rbac_abac(
    role: UserRole,
    resource: &str,
    action: &str,
    is_owner: bool,
    is_gm_only: bool,
) -> bool {
    let res = resource.trim().to_ascii_lowercase();
    let act = action.trim().to_ascii_lowercase();

    // ABAC-01: Secrets MJ strictly reserved to gm / co_gm
    if is_gm_only && !matches!(role, UserRole::Gm | UserRole::CoGm) {
        return false;
    }

    // Personal preferences: every user can manage their own, gm can manage any
    if res == "user_preferences" {
        return is_owner || role == UserRole::Gm;
    }

    // ABAC-04: Archivist conversation ownership
    if res == "archivist_conversation" {
        return match role {
            UserRole::Gm => true,
            UserRole::CoGm | UserRole::Player => is_owner,
            UserRole::Observer => is_owner && act == "read",
        };
    }

    match role {
        UserRole::Gm => true,
        UserRole::CoGm => !matches!(res.as_str(), "users" | "settings"),
        UserRole::Player => match (res.as_str(), act.as_str()) {
            ("theaters" | "sources" | "source_tags" | "settings", "read") => true,
            ("wiki", "read" | "write") => true,
            ("personae", "read") => true,
            ("personae", "write" | "delete") => is_owner,
            ("stage", "read" | "act") => true,
            ("archivist", "read" | "execute") => true,
            _ => false,
        },
        UserRole::Observer => act == "read" && res != "users",
    }
}

pub struct UserStore {
    db_path: PathBuf,
}

impl UserStore {
    pub fn db_path(workspaces_root: &Path) -> PathBuf {
        workspaces_root.join(".dramatis_users.sqlite")
    }

    pub fn open_or_create(workspaces_root: &Path) -> Result<Self, UserStoreError> {
        std::fs::create_dir_all(workspaces_root)?;
        let db_path = Self::db_path(workspaces_root);
        let conn = Connection::open(&db_path)?;
        conn.execute_batch(
            r#"
            PRAGMA journal_mode = WAL;
            PRAGMA foreign_keys = ON;

            CREATE TABLE IF NOT EXISTS users (
                user_id TEXT PRIMARY KEY,
                username TEXT UNIQUE NOT NULL,
                display_name TEXT NOT NULL,
                avatar_color TEXT NOT NULL DEFAULT '#d4af37',
                default_role TEXT NOT NULL DEFAULT 'player',
                created_at INTEGER NOT NULL DEFAULT 0
            );

            CREATE TABLE IF NOT EXISTS theater_memberships (
                user_id TEXT NOT NULL,
                theater_id TEXT NOT NULL,
                role TEXT NOT NULL DEFAULT 'player',
                PRIMARY KEY (user_id, theater_id),
                FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS user_preferences (
                user_id TEXT PRIMARY KEY,
                preferences_json TEXT NOT NULL,
                updated_at INTEGER NOT NULL DEFAULT 0,
                FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
            );
            "#,
        )?;

        let count: i64 = conn.query_row("SELECT COUNT(*) FROM users", [], |r| r.get(0))?;
        if count == 0 {
            conn.execute(
                r#"
                INSERT INTO users (user_id, username, display_name, avatar_color, default_role, created_at)
                VALUES ('default_gm', 'mj', 'Maître de Jeu', '#d4af37', 'gm', strftime('%s','now'))
                "#,
                [],
            )?;
            let def_prefs = serde_json::to_string(&UserPreferences::default())?;
            conn.execute(
                r#"
                INSERT OR IGNORE INTO user_preferences (user_id, preferences_json, updated_at)
                VALUES ('default_gm', ?1, strftime('%s','now'))
                "#,
                params![def_prefs],
            )?;
        }

        Ok(Self { db_path })
    }

    pub fn list_users(&self) -> Result<Vec<UserProfile>, UserStoreError> {
        let conn = Connection::open(&self.db_path)?;
        let mut stmt = conn.prepare(
            "SELECT user_id, username, display_name, avatar_color, default_role, created_at FROM users ORDER BY created_at ASC, display_name ASC",
        )?;
        let rows = stmt.query_map([], |row| {
            let role_raw: String = row.get(4)?;
            Ok(UserProfile {
                user_id: row.get(0)?,
                username: row.get(1)?,
                display_name: row.get(2)?,
                avatar_color: row.get(3)?,
                default_role: UserRole::from_db(&role_raw),
                created_at: row.get(5)?,
            })
        })?;
        let mut out = Vec::new();
        for r in rows {
            out.push(r?);
        }
        Ok(out)
    }

    pub fn get_user(&self, user_id: &str) -> Result<Option<UserProfile>, UserStoreError> {
        let conn = Connection::open(&self.db_path)?;
        let mut stmt = conn.prepare(
            "SELECT user_id, username, display_name, avatar_color, default_role, created_at FROM users WHERE user_id = ?1",
        )?;
        let mut rows = stmt.query_map(params![user_id], |row| {
            let role_raw: String = row.get(4)?;
            Ok(UserProfile {
                user_id: row.get(0)?,
                username: row.get(1)?,
                display_name: row.get(2)?,
                avatar_color: row.get(3)?,
                default_role: UserRole::from_db(&role_raw),
                created_at: row.get(5)?,
            })
        })?;
        if let Some(first) = rows.next() {
            Ok(Some(first?))
        } else {
            Ok(None)
        }
    }

    pub fn create_user(
        &self,
        username: &str,
        display_name: &str,
        avatar_color: Option<&str>,
        default_role: UserRole,
    ) -> Result<UserProfile, UserStoreError> {
        let clean_name = display_name.trim();
        if clean_name.is_empty() {
            return Err(UserStoreError::Invalid(
                "display_name cannot be empty".to_string(),
            ));
        }
        let clean_username = if username.trim().is_empty() {
            clean_name
                .to_ascii_lowercase()
                .chars()
                .map(|c| if c.is_ascii_alphanumeric() { c } else { '_' })
                .collect::<String>()
        } else {
            username.trim().to_ascii_lowercase()
        };
        let user_id = format!("usr_{}", Uuid::new_v4().simple());
        let color = avatar_color
            .map(str::trim)
            .filter(|c| !c.is_empty())
            .unwrap_or(match default_role {
                UserRole::Gm | UserRole::CoGm => "#d4af37",
                UserRole::Player => "#3b82f6",
                UserRole::Observer => "#94a3b8",
            });

        let conn = Connection::open(&self.db_path)?;
        conn.execute(
            r#"
            INSERT INTO users (user_id, username, display_name, avatar_color, default_role, created_at)
            VALUES (?1, ?2, ?3, ?4, ?5, strftime('%s','now'))
            "#,
            params![user_id, clean_username, clean_name, color, default_role.as_str()],
        )?;
        let def_prefs = serde_json::to_string(&UserPreferences::default())?;
        conn.execute(
            "INSERT OR IGNORE INTO user_preferences (user_id, preferences_json, updated_at) VALUES (?1, ?2, strftime('%s','now'))",
            params![user_id, def_prefs],
        )?;
        self.get_user(&user_id)?
            .ok_or_else(|| UserStoreError::NotFound(user_id))
    }

    pub fn update_user(
        &self,
        user_id: &str,
        display_name: Option<&str>,
        avatar_color: Option<&str>,
        default_role: Option<UserRole>,
    ) -> Result<UserProfile, UserStoreError> {
        let current = self
            .get_user(user_id)?
            .ok_or_else(|| UserStoreError::NotFound(user_id.to_string()))?;
        let new_name = display_name
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or(&current.display_name);
        let new_color = avatar_color
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or(&current.avatar_color);
        let new_role = default_role.unwrap_or(current.default_role);
        if user_id == "default_gm" && new_role != UserRole::Gm {
            return Err(UserStoreError::Invalid(
                "Le rôle de default_gm doit rester gm".to_string(),
            ));
        }

        let conn = Connection::open(&self.db_path)?;
        conn.execute(
            "UPDATE users SET display_name = ?1, avatar_color = ?2, default_role = ?3 WHERE user_id = ?4",
            params![new_name, new_color, new_role.as_str(), user_id],
        )?;
        self.get_user(user_id)?
            .ok_or_else(|| UserStoreError::NotFound(user_id.to_string()))
    }

    pub fn delete_user(&self, user_id: &str) -> Result<(), UserStoreError> {
        if user_id == "default_gm" {
            return Err(UserStoreError::Invalid(
                "Impossible de supprimer le profil Maître de Jeu par défaut".to_string(),
            ));
        }
        let conn = Connection::open(&self.db_path)?;
        let affected = conn.execute("DELETE FROM users WHERE user_id = ?1", params![user_id])?;
        if affected == 0 {
            return Err(UserStoreError::NotFound(user_id.to_string()));
        }
        Ok(())
    }

    pub fn get_preferences(&self, user_id: &str) -> Result<UserPreferences, UserStoreError> {
        let conn = Connection::open(&self.db_path)?;
        let res: Result<String, rusqlite::Error> = conn.query_row(
            "SELECT preferences_json FROM user_preferences WHERE user_id = ?1",
            params![user_id],
            |row| row.get(0),
        );
        match res {
            Ok(json_str) => Ok(serde_json::from_str(&json_str).unwrap_or_default()),
            Err(rusqlite::Error::QueryReturnedNoRows) => Ok(UserPreferences::default()),
            Err(e) => Err(UserStoreError::Sqlite(e)),
        }
    }

    pub fn save_preferences(
        &self,
        user_id: &str,
        prefs: &UserPreferences,
    ) -> Result<UserPreferences, UserStoreError> {
        if self.get_user(user_id)?.is_none() {
            return Err(UserStoreError::NotFound(user_id.to_string()));
        }
        let json_str = serde_json::to_string(prefs)?;
        let conn = Connection::open(&self.db_path)?;
        conn.execute(
            r#"
            INSERT INTO user_preferences (user_id, preferences_json, updated_at)
            VALUES (?1, ?2, strftime('%s','now'))
            ON CONFLICT(user_id) DO UPDATE SET
                preferences_json = excluded.preferences_json,
                updated_at = strftime('%s','now')
            "#,
            params![user_id, json_str],
        )?;
        Ok(prefs.clone())
    }

    pub fn get_theater_role(
        &self,
        user_id: &str,
        theater_id: &str,
    ) -> Result<UserRole, UserStoreError> {
        let conn = Connection::open(&self.db_path)?;
        let specific: Result<String, rusqlite::Error> = conn.query_row(
            "SELECT role FROM theater_memberships WHERE user_id = ?1 AND theater_id = ?2",
            params![user_id, theater_id],
            |r| r.get(0),
        );
        if let Ok(raw) = specific {
            return Ok(UserRole::from_db(&raw));
        }
        Ok(self
            .get_user(user_id)?
            .map(|u| u.default_role)
            .unwrap_or(UserRole::Gm))
    }

    pub fn set_theater_role(
        &self,
        user_id: &str,
        theater_id: &str,
        role: UserRole,
    ) -> Result<TheaterMembership, UserStoreError> {
        if self.get_user(user_id)?.is_none() {
            return Err(UserStoreError::NotFound(user_id.to_string()));
        }
        let conn = Connection::open(&self.db_path)?;
        conn.execute(
            r#"
            INSERT INTO theater_memberships (user_id, theater_id, role)
            VALUES (?1, ?2, ?3)
            ON CONFLICT(user_id, theater_id) DO UPDATE SET role = excluded.role
            "#,
            params![user_id, theater_id, role.as_str()],
        )?;
        Ok(TheaterMembership {
            user_id: user_id.to_string(),
            theater_id: theater_id.to_string(),
            role,
        })
    }

    pub fn list_theater_members(
        &self,
        theater_id: &str,
    ) -> Result<Vec<(UserProfile, UserRole)>, UserStoreError> {
        let users = self.list_users()?;
        let mut out = Vec::with_capacity(users.len());
        for u in users {
            let role = self.get_theater_role(&u.user_id, theater_id)?;
            out.push((u, role));
        }
        Ok(out)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn test_user_store_crud_preferences_and_memberships() {
        let tmp = tempdir().unwrap();
        let store = UserStore::open_or_create(tmp.path()).unwrap();

        let users = store.list_users().unwrap();
        assert_eq!(users.len(), 1);
        assert_eq!(users[0].user_id, "default_gm");
        assert_eq!(users[0].default_role, UserRole::Gm);
        assert!(store.delete_user("default_gm").is_err());

        let alice = store
            .create_user("alice", "Alice (Mage)", None, UserRole::Player)
            .unwrap();
        assert_eq!(alice.default_role, UserRole::Player);

        let mut prefs = store.get_preferences(&alice.user_id).unwrap();
        prefs.ui_locale = "en".to_string();
        prefs.archivist_history_turns = 6;
        store.save_preferences(&alice.user_id, &prefs).unwrap();
        let reloaded = store.get_preferences(&alice.user_id).unwrap();
        assert_eq!(reloaded.ui_locale, "en");
        assert_eq!(reloaded.archivist_history_turns, 6);

        // Theater membership override
        assert_eq!(
            store
                .get_theater_role(&alice.user_id, "ArsMagica.dramatis")
                .unwrap(),
            UserRole::Player
        );
        store
            .set_theater_role(&alice.user_id, "ArsMagica.dramatis", UserRole::CoGm)
            .unwrap();
        assert_eq!(
            store
                .get_theater_role(&alice.user_id, "ArsMagica.dramatis")
                .unwrap(),
            UserRole::CoGm
        );

        store.delete_user(&alice.user_id).unwrap();
        assert!(store.get_user(&alice.user_id).unwrap().is_none());
    }

    #[test]
    fn test_rbac_abac_matrix() {
        assert!(evaluate_rbac_abac(
            UserRole::Gm,
            "settings",
            "write",
            false,
            true
        ));
        assert!(!evaluate_rbac_abac(
            UserRole::Player,
            "wiki",
            "read",
            false,
            true
        ));
        assert!(evaluate_rbac_abac(
            UserRole::Player,
            "personae",
            "write",
            true,
            false
        ));
        assert!(!evaluate_rbac_abac(
            UserRole::Player,
            "personae",
            "write",
            false,
            false
        ));
        assert!(evaluate_rbac_abac(
            UserRole::Player,
            "archivist_conversation",
            "delete",
            true,
            false
        ));
        assert!(!evaluate_rbac_abac(
            UserRole::Player,
            "archivist_conversation",
            "read",
            false,
            false
        ));
        assert!(!evaluate_rbac_abac(
            UserRole::Observer,
            "wiki",
            "write",
            true,
            false
        ));
    }
}
