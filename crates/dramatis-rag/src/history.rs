use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use thiserror::Error;

static ID_SEQ: AtomicU64 = AtomicU64::new(1);

fn next_id(prefix: &str) -> String {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let seq = ID_SEQ.fetch_add(1, Ordering::Relaxed);
    format!("{}_{:x}_{}", prefix, nanos, seq)
}

#[derive(Error, Debug)]
pub enum HistoryError {
    #[error("SQLite error: {0}")]
    Sqlite(#[from] rusqlite::Error),
    #[error("IO error: {0}")]
    Io(#[from] std::io::Error),
    #[error("Conversation not found: {0}")]
    NotFound(String),
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ArchivistConversation {
    pub id: String,
    pub user_id: String,
    pub title: String,
    pub pinned: bool,
    pub created_at: i64,
    pub updated_at: i64,
    pub message_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ArchivistMessageRecord {
    pub id: String,
    pub conversation_id: String,
    pub role: String,
    pub content: String,
    pub model_used: Option<String>,
    pub citations_json: String,
    pub documentary_silence: bool,
    pub created_at: i64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub response_time_ms: Option<u64>,
}

pub struct ArchivistHistoryStore {
    db_path: PathBuf,
}

impl ArchivistHistoryStore {
    pub fn db_path(theater_root: &Path) -> PathBuf {
        theater_root
            .join("04_index")
            .join("archivist_history.sqlite")
    }

    pub fn open_or_create(theater_root: &Path) -> Result<Self, HistoryError> {
        let index_dir = theater_root.join("04_index");
        std::fs::create_dir_all(&index_dir)?;
        let db_path = Self::db_path(theater_root);
        let conn = Connection::open(&db_path)?;
        conn.execute_batch(
            r#"
            PRAGMA journal_mode = WAL;
            PRAGMA foreign_keys = ON;

            CREATE TABLE IF NOT EXISTS archivist_conversations (
                id TEXT PRIMARY KEY,
                user_id TEXT NOT NULL,
                title TEXT NOT NULL,
                pinned INTEGER NOT NULL DEFAULT 0,
                created_at INTEGER NOT NULL DEFAULT 0,
                updated_at INTEGER NOT NULL DEFAULT 0,
                rolling_summary TEXT NOT NULL DEFAULT '',
                active_entities_json TEXT NOT NULL DEFAULT '[]'
            );

            CREATE TABLE IF NOT EXISTS archivist_messages (
                id TEXT PRIMARY KEY,
                conversation_id TEXT NOT NULL,
                role TEXT NOT NULL,
                content TEXT NOT NULL,
                model_used TEXT,
                citations_json TEXT NOT NULL DEFAULT '[]',
                documentary_silence INTEGER NOT NULL DEFAULT 0,
                created_at INTEGER NOT NULL DEFAULT 0,
                response_time_ms INTEGER,
                FOREIGN KEY (conversation_id) REFERENCES archivist_conversations(id) ON DELETE CASCADE
            );

            CREATE INDEX IF NOT EXISTS idx_arch_conv_user ON archivist_conversations(user_id, updated_at DESC);
            CREATE INDEX IF NOT EXISTS idx_arch_msg_conv ON archivist_messages(conversation_id, created_at ASC);
            "#,
        )?;
        // Safe idempotent migrations for pre-existing SQLite databases
        let _ = conn.execute(
            "ALTER TABLE archivist_messages ADD COLUMN response_time_ms INTEGER",
            [],
        );
        let _ = conn.execute(
            "ALTER TABLE archivist_conversations ADD COLUMN rolling_summary TEXT NOT NULL DEFAULT ''",
            [],
        );
        let _ = conn.execute(
            "ALTER TABLE archivist_conversations ADD COLUMN active_entities_json TEXT NOT NULL DEFAULT '[]'",
            [],
        );
        Ok(Self { db_path })
    }

    pub fn create_conversation(
        &self,
        user_id: &str,
        title: &str,
    ) -> Result<ArchivistConversation, HistoryError> {
        let id = next_id("conv");
        let clean_title: String = title.trim().chars().take(80).collect();
        let final_title = if clean_title.is_empty() {
            "Nouvelle conversation".to_string()
        } else {
            clean_title
        };
        let conn = Connection::open(&self.db_path)?;
        conn.execute(
            r#"
            INSERT INTO archivist_conversations (id, user_id, title, pinned, created_at, updated_at)
            VALUES (?1, ?2, ?3, 0, strftime('%s','now'), strftime('%s','now'))
            "#,
            params![id, user_id, final_title],
        )?;
        self.get_conversation(&id)?
            .ok_or(HistoryError::NotFound(id))
    }

    pub fn get_conversation(
        &self,
        conv_id: &str,
    ) -> Result<Option<ArchivistConversation>, HistoryError> {
        let conn = Connection::open(&self.db_path)?;
        let mut stmt = conn.prepare(
            r#"
            SELECT c.id, c.user_id, c.title, c.pinned, c.created_at, c.updated_at,
                   (SELECT COUNT(*) FROM archivist_messages m WHERE m.conversation_id = c.id)
            FROM archivist_conversations c
            WHERE c.id = ?1
            "#,
        )?;
        let mut rows = stmt.query_map(params![conv_id], |row| {
            let pinned_int: i64 = row.get(3)?;
            let count_i64: i64 = row.get(6)?;
            Ok(ArchivistConversation {
                id: row.get(0)?,
                user_id: row.get(1)?,
                title: row.get(2)?,
                pinned: pinned_int != 0,
                created_at: row.get(4)?,
                updated_at: row.get(5)?,
                message_count: usize::try_from(count_i64).unwrap_or(0),
            })
        })?;
        if let Some(first) = rows.next() {
            Ok(Some(first?))
        } else {
            Ok(None)
        }
    }

    pub fn list_conversations(
        &self,
        user_id: Option<&str>,
    ) -> Result<Vec<ArchivistConversation>, HistoryError> {
        let conn = Connection::open(&self.db_path)?;
        let mut out = Vec::new();
        if let Some(uid) = user_id {
            let mut stmt = conn.prepare(
                r#"
                SELECT c.id, c.user_id, c.title, c.pinned, c.created_at, c.updated_at,
                       (SELECT COUNT(*) FROM archivist_messages m WHERE m.conversation_id = c.id)
                FROM archivist_conversations c
                WHERE c.user_id = ?1
                ORDER BY c.pinned DESC, c.updated_at DESC, c.rowid DESC
                "#,
            )?;
            let rows = stmt.query_map(params![uid], |row| {
                let pinned_int: i64 = row.get(3)?;
                let count_i64: i64 = row.get(6)?;
                Ok(ArchivistConversation {
                    id: row.get(0)?,
                    user_id: row.get(1)?,
                    title: row.get(2)?,
                    pinned: pinned_int != 0,
                    created_at: row.get(4)?,
                    updated_at: row.get(5)?,
                    message_count: usize::try_from(count_i64).unwrap_or(0),
                })
            })?;
            for r in rows {
                out.push(r?);
            }
        } else {
            let mut stmt = conn.prepare(
                r#"
                SELECT c.id, c.user_id, c.title, c.pinned, c.created_at, c.updated_at,
                       (SELECT COUNT(*) FROM archivist_messages m WHERE m.conversation_id = c.id)
                FROM archivist_conversations c
                ORDER BY c.pinned DESC, c.updated_at DESC, c.rowid DESC
                "#,
            )?;
            let rows = stmt.query_map([], |row| {
                let pinned_int: i64 = row.get(3)?;
                let count_i64: i64 = row.get(6)?;
                Ok(ArchivistConversation {
                    id: row.get(0)?,
                    user_id: row.get(1)?,
                    title: row.get(2)?,
                    pinned: pinned_int != 0,
                    created_at: row.get(4)?,
                    updated_at: row.get(5)?,
                    message_count: usize::try_from(count_i64).unwrap_or(0),
                })
            })?;
            for r in rows {
                out.push(r?);
            }
        }
        Ok(out)
    }

    pub fn update_conversation(
        &self,
        conv_id: &str,
        title: Option<&str>,
        pinned: Option<bool>,
    ) -> Result<ArchivistConversation, HistoryError> {
        let current = self
            .get_conversation(conv_id)?
            .ok_or_else(|| HistoryError::NotFound(conv_id.to_string()))?;
        let new_title = title
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or(&current.title);
        let new_pinned = if pinned.unwrap_or(current.pinned) {
            1i64
        } else {
            0i64
        };
        let conn = Connection::open(&self.db_path)?;
        conn.execute(
            "UPDATE archivist_conversations SET title = ?1, pinned = ?2, updated_at = strftime('%s','now') WHERE id = ?3",
            params![new_title, new_pinned, conv_id],
        )?;
        self.get_conversation(conv_id)?
            .ok_or_else(|| HistoryError::NotFound(conv_id.to_string()))
    }

    pub fn delete_conversation(&self, conv_id: &str) -> Result<(), HistoryError> {
        let conn = Connection::open(&self.db_path)?;
        let affected = conn.execute(
            "DELETE FROM archivist_conversations WHERE id = ?1",
            params![conv_id],
        )?;
        if affected == 0 {
            return Err(HistoryError::NotFound(conv_id.to_string()));
        }
        Ok(())
    }

    #[allow(clippy::too_many_arguments)]
    pub fn append_message(
        &self,
        conversation_id: &str,
        role: &str,
        content: &str,
        model_used: Option<&str>,
        citations_json: &str,
        documentary_silence: bool,
        response_time_ms: Option<u64>,
    ) -> Result<ArchivistMessageRecord, HistoryError> {
        if self.get_conversation(conversation_id)?.is_none() {
            return Err(HistoryError::NotFound(conversation_id.to_string()));
        }
        let id = next_id("msg");
        let silence_i64 = if documentary_silence { 1i64 } else { 0i64 };
        let resp_ms_i64 = response_time_ms.map(|v| v as i64);
        let conn = Connection::open(&self.db_path)?;
        conn.execute(
            r#"
            INSERT INTO archivist_messages
                (id, conversation_id, role, content, model_used, citations_json, documentary_silence, created_at, response_time_ms)
            VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, strftime('%s','now'), ?8)
            "#,
            params![
                id,
                conversation_id,
                role,
                content,
                model_used,
                citations_json,
                silence_i64,
                resp_ms_i64,
            ],
        )?;
        conn.execute(
            "UPDATE archivist_conversations SET updated_at = strftime('%s','now') WHERE id = ?1",
            params![conversation_id],
        )?;
        let mut stmt = conn.prepare(
            "SELECT id, conversation_id, role, content, model_used, citations_json, documentary_silence, created_at, response_time_ms FROM archivist_messages WHERE id = ?1",
        )?;
        let rec = stmt.query_row(params![id], |row| {
            let sil: i64 = row.get(6)?;
            let rt: Option<i64> = row.get(8)?;
            Ok(ArchivistMessageRecord {
                id: row.get(0)?,
                conversation_id: row.get(1)?,
                role: row.get(2)?,
                content: row.get(3)?,
                model_used: row.get(4)?,
                citations_json: row.get(5)?,
                documentary_silence: sil != 0,
                created_at: row.get(7)?,
                response_time_ms: rt.map(|v| v.max(0) as u64),
            })
        })?;
        Ok(rec)
    }

    pub fn list_messages(
        &self,
        conversation_id: &str,
    ) -> Result<Vec<ArchivistMessageRecord>, HistoryError> {
        let conn = Connection::open(&self.db_path)?;
        let mut stmt = conn.prepare(
            r#"
            SELECT id, conversation_id, role, content, model_used, citations_json, documentary_silence, created_at, response_time_ms
            FROM archivist_messages
            WHERE conversation_id = ?1
            ORDER BY created_at ASC, rowid ASC
            "#,
        )?;
        let rows = stmt.query_map(params![conversation_id], |row| {
            let sil: i64 = row.get(6)?;
            let rt: Option<i64> = row.get(8)?;
            Ok(ArchivistMessageRecord {
                id: row.get(0)?,
                conversation_id: row.get(1)?,
                role: row.get(2)?,
                content: row.get(3)?,
                model_used: row.get(4)?,
                citations_json: row.get(5)?,
                documentary_silence: sil != 0,
                created_at: row.get(7)?,
                response_time_ms: rt.map(|v| v.max(0) as u64),
            })
        })?;
        let mut out = Vec::new();
        for r in rows {
            out.push(r?);
        }
        Ok(out)
    }

    /// Returns the last `max_turns` turns (`max_turns * 2` messages) ordered chronologically.
    pub fn recent_turns(
        &self,
        conversation_id: &str,
        max_turns: usize,
    ) -> Result<Vec<(String, String)>, HistoryError> {
        if max_turns == 0 {
            return Ok(Vec::new());
        }
        let all = self.list_messages(conversation_id)?;
        let limit_msgs = max_turns.saturating_mul(2);
        let start = all.len().saturating_sub(limit_msgs);
        Ok(all[start..]
            .iter()
            .map(|m| {
                let llm_role = if m.role == "user" {
                    "user".to_string()
                } else {
                    "assistant".to_string()
                };
                (llm_role, m.content.clone())
            })
            .collect())
    }

    pub fn get_conversation_memory(
        &self,
        conversation_id: &str,
    ) -> Result<(String, Vec<String>), HistoryError> {
        let conn = Connection::open(&self.db_path)?;
        let mut stmt = conn.prepare(
            "SELECT rolling_summary, active_entities_json FROM archivist_conversations WHERE id = ?1",
        )?;
        let mut rows = stmt.query(params![conversation_id])?;
        if let Some(r) = rows.next()? {
            let summary: String = r.get::<_, Option<String>>(0)?.unwrap_or_default();
            let ents_json: String = r
                .get::<_, Option<String>>(1)?
                .unwrap_or_else(|| "[]".to_string());
            let ents: Vec<String> = serde_json::from_str(&ents_json).unwrap_or_default();
            Ok((summary, ents))
        } else {
            Ok((String::new(), Vec::new()))
        }
    }

    pub fn update_conversation_memory(
        &self,
        conversation_id: &str,
        rolling_summary: &str,
        active_entities: &[String],
    ) -> Result<(), HistoryError> {
        let ents_json = serde_json::to_string(active_entities).unwrap_or_else(|_| "[]".to_string());
        let conn = Connection::open(&self.db_path)?;
        conn.execute(
            "UPDATE archivist_conversations SET rolling_summary = ?1, active_entities_json = ?2 WHERE id = ?3",
            params![rolling_summary, ents_json, conversation_id],
        )?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn test_archivist_history_lifecycle_and_recent_turns() {
        let tmp = tempdir().unwrap();
        let store = ArchivistHistoryStore::open_or_create(tmp.path()).unwrap();

        let conv = store
            .create_conversation("default_gm", "Règles de magie")
            .unwrap();
        assert_eq!(conv.user_id, "default_gm");
        assert!(!conv.pinned);

        store
            .append_message(&conv.id, "user", "Q1?", None, "[]", false, None)
            .unwrap();
        store
            .append_message(
                &conv.id,
                "archivist",
                "R1.",
                Some("gemini"),
                "[]",
                false,
                Some(420),
            )
            .unwrap();
        store
            .append_message(&conv.id, "user", "Q2?", None, "[]", false, None)
            .unwrap();
        store
            .append_message(
                &conv.id,
                "archivist",
                "R2.",
                Some("gemini"),
                "[]",
                false,
                Some(1250),
            )
            .unwrap();

        let turns = store.recent_turns(&conv.id, 1).unwrap();
        assert_eq!(turns.len(), 2);
        assert_eq!(turns[0], ("user".to_string(), "Q2?".to_string()));
        assert_eq!(turns[1], ("assistant".to_string(), "R2.".to_string()));

        let pinned = store
            .update_conversation(&conv.id, Some("Magie Hermétique"), Some(true))
            .unwrap();
        assert!(pinned.pinned);
        assert_eq!(pinned.title, "Magie Hermétique");
        assert_eq!(pinned.message_count, 4);

        let (s0, e0) = store.get_conversation_memory(&conv.id).unwrap();
        assert!(s0.is_empty());
        assert!(e0.is_empty());
        store
            .update_conversation_memory(
                &conv.id,
                "- Sujet: Gwidion",
                &["Gwidion +60 years".to_string()],
            )
            .unwrap();
        let (s1, e1) = store.get_conversation_memory(&conv.id).unwrap();
        assert_eq!(s1, "- Sujet: Gwidion");
        assert_eq!(e1, vec!["Gwidion +60 years".to_string()]);

        store.delete_conversation(&conv.id).unwrap();
        assert!(store.get_conversation(&conv.id).unwrap().is_none());
    }
}
