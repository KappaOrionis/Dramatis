use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use thiserror::Error;

use crate::rrf::{ReciprocalRankFusion, ScoredDocument};
use crate::tantivy_search::{TantivyBatchDoc, TantivyError, TantivySearchEngine};
use dramatis_core::TheaterDatabaseInitializer;

#[derive(Error, Debug)]
pub enum HybridError {
    #[error("Tantivy search error: {0}")]
    Tantivy(#[from] TantivyError),
    #[error("Database error: {0}")]
    Db(#[from] rusqlite::Error),
    #[error("Schema init error: {0}")]
    Schema(#[from] dramatis_core::database::SchemaInitError),
    #[error("IO error: {0}")]
    Io(#[from] std::io::Error),
    #[error("JSON error: {0}")]
    Json(#[from] serde_json::Error),
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HybridSearchResult {
    pub doc_id: String,
    pub title: String,
    pub rrf_score: f64,
    pub source_path: String,
    pub excerpt: String,
    pub page: Option<u32>,
    pub graph_neighbors: Vec<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct HybridChunkMetadata {
    pub parent_id: Option<String>,
    pub section_heading: Option<String>,
    pub document_type: Option<String>,
    pub content_kind: Option<String>,
    pub is_house_rule: bool,
    pub prev_chunk_id: Option<String>,
    pub next_chunk_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VectorEmbeddingRecord {
    pub doc_id: String,
    pub title: String,
    pub text: String,
    pub source_path: String,
    pub page: Option<u32>,
    #[serde(default)]
    pub model_id: String,
    pub embedding: Vec<f32>,
    #[serde(default)]
    pub parent_id: Option<String>,
    #[serde(default)]
    pub section_heading: Option<String>,
    #[serde(default)]
    pub document_type: Option<String>,
    #[serde(default)]
    pub content_kind: Option<String>,
    #[serde(default)]
    pub is_house_rule: bool,
    #[serde(default)]
    pub prev_chunk_id: Option<String>,
    #[serde(default)]
    pub next_chunk_id: Option<String>,
}

#[derive(Debug, Clone)]
pub struct HybridBatchDoc {
    pub doc_id: String,
    pub title: String,
    pub body: String,
    pub source_path: String,
    pub page: Option<u32>,
    pub embedding: Option<Vec<f32>>,
}

pub struct HybridSearchEngine {
    tantivy: TantivySearchEngine,
    knowledge_db_path: PathBuf,
    lexicon_path: PathBuf,
    vectors_db_path: PathBuf,
    vectors: Vec<VectorEmbeddingRecord>,
}

fn encode_f32_blob(vec: &[f32]) -> Vec<u8> {
    let mut bytes = Vec::with_capacity(vec.len() * 4);
    for &v in vec {
        bytes.extend_from_slice(&v.to_le_bytes());
    }
    bytes
}

fn decode_f32_blob(bytes: &[u8]) -> Vec<f32> {
    bytes
        .chunks_exact(4)
        .map(|chunk| f32::from_le_bytes([chunk[0], chunk[1], chunk[2], chunk[3]]))
        .collect()
}

fn init_vectors_db(db_path: &Path) -> Result<(), HybridError> {
    let conn = Connection::open(db_path)?;
    conn.execute_batch(
        r#"
        PRAGMA journal_mode = WAL;
        CREATE TABLE IF NOT EXISTS chunk_embeddings (
            doc_id TEXT PRIMARY KEY,
            title TEXT NOT NULL,
            text TEXT NOT NULL,
            source_path TEXT NOT NULL,
            page INTEGER,
            model_id TEXT NOT NULL DEFAULT '',
            dimensions INTEGER NOT NULL,
            vector_blob BLOB NOT NULL,
            updated_at INTEGER NOT NULL DEFAULT 0
        );
        CREATE INDEX IF NOT EXISTS idx_vec_source ON chunk_embeddings(source_path);
        "#,
    )?;
    for alter_sql in [
        "ALTER TABLE chunk_embeddings ADD COLUMN parent_id TEXT",
        "ALTER TABLE chunk_embeddings ADD COLUMN section_heading TEXT",
        "ALTER TABLE chunk_embeddings ADD COLUMN document_type TEXT",
        "ALTER TABLE chunk_embeddings ADD COLUMN content_kind TEXT",
        "ALTER TABLE chunk_embeddings ADD COLUMN is_house_rule INTEGER NOT NULL DEFAULT 0",
        "ALTER TABLE chunk_embeddings ADD COLUMN prev_chunk_id TEXT",
        "ALTER TABLE chunk_embeddings ADD COLUMN next_chunk_id TEXT",
    ] {
        let _ = conn.execute(alter_sql, []);
    }
    Ok(())
}

fn load_vectors_from_sqlite(db_path: &Path) -> Result<Vec<VectorEmbeddingRecord>, HybridError> {
    let conn = Connection::open(db_path)?;
    let mut stmt = conn.prepare(
        "SELECT doc_id, title, text, source_path, page, model_id, vector_blob, parent_id, section_heading, document_type, content_kind, is_house_rule, prev_chunk_id, next_chunk_id FROM chunk_embeddings",
    )?;
    let rows = stmt.query_map([], |row| {
        let blob: Vec<u8> = row.get(6)?;
        let page_opt: Option<i64> = row.get(4)?;
        let house_rule_i64: i64 = row.get(11)?;
        Ok(VectorEmbeddingRecord {
            doc_id: row.get(0)?,
            title: row.get(1)?,
            text: row.get(2)?,
            source_path: row.get(3)?,
            page: page_opt.and_then(|p| u32::try_from(p).ok()),
            model_id: row.get(5)?,
            embedding: decode_f32_blob(&blob),
            parent_id: row.get(7)?,
            section_heading: row.get(8)?,
            document_type: row.get(9)?,
            content_kind: row.get(10)?,
            is_house_rule: house_rule_i64 != 0,
            prev_chunk_id: row.get(12)?,
            next_chunk_id: row.get(13)?,
        })
    })?;
    let mut out = Vec::new();
    for r in rows {
        out.push(r?);
    }
    Ok(out)
}

impl HybridSearchEngine {
    pub fn open_or_create(index_dir: &Path, theater_root: &Path) -> Result<Self, HybridError> {
        let tantivy_dir = index_dir.join("tantivy");
        let tantivy = TantivySearchEngine::open_or_create(&tantivy_dir)?;

        // Support both 04_index/knowledge_graph.sqlite and root/knowledge_graph.sqlite
        let idx_kg = index_dir.join("knowledge_graph.sqlite");
        let root_kg = theater_root.join("knowledge_graph.sqlite");
        let knowledge_db_path = if root_kg.exists() && !idx_kg.exists() {
            root_kg
        } else {
            TheaterDatabaseInitializer::init_knowledge_graph_db(&idx_kg)?;
            idx_kg
        };

        let lexicon_path = theater_root.join("lexicon.yaml");
        let vectors_db_path = index_dir.join("vectors.sqlite");
        init_vectors_db(&vectors_db_path)?;
        let vectors = load_vectors_from_sqlite(&vectors_db_path).unwrap_or_default();

        Ok(Self {
            tantivy,
            knowledge_db_path,
            lexicon_path,
            vectors_db_path,
            vectors,
        })
    }

    pub fn index_documents_batch(
        &mut self,
        docs: &[HybridBatchDoc],
        embedding_model_id: &str,
    ) -> Result<usize, HybridError> {
        let empty_meta: Vec<Option<&HybridChunkMetadata>> = vec![None; docs.len()];
        self.index_documents_batch_internal(docs, &empty_meta, embedding_model_id)
    }

    pub fn index_documents_batch_with_metadata(
        &mut self,
        docs: &[(HybridBatchDoc, HybridChunkMetadata)],
        embedding_model_id: &str,
    ) -> Result<usize, HybridError> {
        let batch: Vec<HybridBatchDoc> = docs.iter().map(|(d, _)| d.clone()).collect();
        let metas: Vec<Option<&HybridChunkMetadata>> = docs.iter().map(|(_, m)| Some(m)).collect();
        self.index_documents_batch_internal(&batch, &metas, embedding_model_id)
    }

    fn index_documents_batch_internal(
        &mut self,
        docs: &[HybridBatchDoc],
        metas: &[Option<&HybridChunkMetadata>],
        embedding_model_id: &str,
    ) -> Result<usize, HybridError> {
        if docs.is_empty() {
            return Ok(0);
        }

        // 1. Tantivy Batch Lexical Indexing (single IndexWriter + single commit)
        let tantivy_docs: Vec<TantivyBatchDoc> = docs
            .iter()
            .map(|d| TantivyBatchDoc {
                id: d.doc_id.clone(),
                title: d.title.clone(),
                content: d.body.clone(),
                source_path: d.source_path.clone(),
                page: d.page,
            })
            .collect();
        self.tantivy.index_documents_batch(&tantivy_docs)?;

        // 2. Transactional Binary Vector Storage in SQLite
        let has_embeddings = docs.iter().any(|d| d.embedding.is_some());
        if has_embeddings {
            init_vectors_db(&self.vectors_db_path)?;
            let mut conn = Connection::open(&self.vectors_db_path)?;
            let tx = conn.transaction()?;
            {
                let mut stmt = tx.prepare(
                    r#"
                    INSERT INTO chunk_embeddings (
                        doc_id, title, text, source_path, page, model_id, dimensions, vector_blob,
                        parent_id, section_heading, document_type, content_kind, is_house_rule, prev_chunk_id, next_chunk_id,
                        updated_at
                    )
                    VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, strftime('%s','now'))
                    ON CONFLICT(doc_id) DO UPDATE SET
                        title = excluded.title,
                        text = excluded.text,
                        source_path = excluded.source_path,
                        page = excluded.page,
                        model_id = excluded.model_id,
                        dimensions = excluded.dimensions,
                        vector_blob = excluded.vector_blob,
                        parent_id = excluded.parent_id,
                        section_heading = excluded.section_heading,
                        document_type = excluded.document_type,
                        content_kind = excluded.content_kind,
                        is_house_rule = excluded.is_house_rule,
                        prev_chunk_id = excluded.prev_chunk_id,
                        next_chunk_id = excluded.next_chunk_id,
                        updated_at = strftime('%s','now')
                    "#,
                )?;

                for (idx, d) in docs.iter().enumerate() {
                    if let Some(emb) = &d.embedding {
                        if emb.is_empty() {
                            continue;
                        }
                        let meta = metas.get(idx).copied().flatten();
                        let preview: String = d.body.chars().take(1200).collect();
                        let blob = encode_f32_blob(emb);
                        let page_i64 = d.page.map(|p| p as i64);
                        let parent_id = meta.and_then(|m| m.parent_id.clone());
                        let section_heading = meta.and_then(|m| m.section_heading.clone());
                        let document_type = meta.and_then(|m| m.document_type.clone());
                        let content_kind = meta.and_then(|m| m.content_kind.clone());
                        let is_house_rule = meta.map(|m| m.is_house_rule).unwrap_or(false);
                        let prev_chunk_id = meta.and_then(|m| m.prev_chunk_id.clone());
                        let next_chunk_id = meta.and_then(|m| m.next_chunk_id.clone());

                        stmt.execute(params![
                            d.doc_id,
                            d.title,
                            preview,
                            d.source_path,
                            page_i64,
                            embedding_model_id,
                            emb.len() as i64,
                            blob,
                            parent_id,
                            section_heading,
                            document_type,
                            content_kind,
                            if is_house_rule { 1i64 } else { 0i64 },
                            prev_chunk_id,
                            next_chunk_id,
                        ])?;

                        self.vectors.retain(|v| v.doc_id != d.doc_id);
                        self.vectors.push(VectorEmbeddingRecord {
                            doc_id: d.doc_id.clone(),
                            title: d.title.clone(),
                            text: preview,
                            source_path: d.source_path.clone(),
                            page: d.page,
                            model_id: embedding_model_id.to_string(),
                            embedding: emb.clone(),
                            parent_id,
                            section_heading,
                            document_type,
                            content_kind,
                            is_house_rule,
                            prev_chunk_id,
                            next_chunk_id,
                        });
                    }
                }
            }
            tx.commit()?;
        }

        Ok(docs.len())
    }

    /// Returns `(prev_text, next_text)` for a chunk using its stored `prev_chunk_id` / `next_chunk_id` links.
    pub fn get_neighbor_texts(&self, doc_id: &str) -> (Option<String>, Option<String>) {
        let Some(rec) = self.vectors.iter().find(|v| v.doc_id == doc_id) else {
            return (None, None);
        };
        let prev = rec
            .prev_chunk_id
            .as_deref()
            .and_then(|pid| self.vectors.iter().find(|v| v.doc_id == pid))
            .map(|v| v.text.clone());
        let next = rec
            .next_chunk_id
            .as_deref()
            .and_then(|nid| self.vectors.iter().find(|v| v.doc_id == nid))
            .map(|v| v.text.clone());
        (prev, next)
    }

    pub fn index_document(
        &mut self,
        doc_id: &str,
        title: &str,
        body: &str,
        source_path: &str,
        page: Option<u32>,
        embedding: Option<Vec<f32>>,
    ) -> Result<(), HybridError> {
        self.index_documents_batch(
            &[HybridBatchDoc {
                doc_id: doc_id.to_string(),
                title: title.to_string(),
                body: body.to_string(),
                source_path: source_path.to_string(),
                page,
                embedding,
            }],
            "",
        )?;
        Ok(())
    }

    pub fn upsert_graph_entity(
        &self,
        entity_id: &str,
        canonical_title: &str,
        category: &str,
        relative_path: &str,
        summary: &str,
    ) -> Result<(), HybridError> {
        TheaterDatabaseInitializer::init_knowledge_graph_db(&self.knowledge_db_path)?;
        let conn = Connection::open(&self.knowledge_db_path)?;
        conn.execute(
            r#"
            INSERT INTO entities (entity_id, canonical_title, category, relative_path, summary, updated_at)
            VALUES (?1, ?2, ?3, ?4, ?5, strftime('%s','now'))
            ON CONFLICT(entity_id) DO UPDATE SET
                canonical_title = excluded.canonical_title,
                category = excluded.category,
                relative_path = excluded.relative_path,
                summary = excluded.summary,
                updated_at = strftime('%s','now')
            "#,
            params![entity_id, canonical_title, category, relative_path, summary],
        )?;
        Ok(())
    }

    pub fn add_graph_relationship(
        &self,
        source_entity_id: &str,
        target_entity_id: &str,
        relation_type: &str,
        weight: f64,
    ) -> Result<(), HybridError> {
        TheaterDatabaseInitializer::init_knowledge_graph_db(&self.knowledge_db_path)?;
        let conn = Connection::open(&self.knowledge_db_path)?;
        conn.execute(
            r#"
            INSERT INTO relationships (source_entity_id, target_entity_id, relation_type, weight)
            VALUES (?1, ?2, ?3, ?4)
            "#,
            params![source_entity_id, target_entity_id, relation_type, weight],
        )?;
        Ok(())
    }

    pub fn search_hybrid(
        &self,
        query: &str,
        query_vector: Option<&[f32]>,
        limit: usize,
    ) -> Result<Vec<HybridSearchResult>, HybridError> {
        // 0. Bilingual Lexicon Query Expansion (WIK-08)
        let expanded_query = if self.lexicon_path.exists() {
            if let Ok(lex) = crate::lexicon::LexiconEngine::from_file(&self.lexicon_path) {
                let extra = lex.expand_query(query);
                if extra.is_empty() {
                    query.to_string()
                } else {
                    format!("{} {}", query, extra.join(" "))
                }
            } else {
                query.to_string()
            }
        } else {
            query.to_string()
        };

        // 1. Tantivy Lexical Search
        let tantivy_hits = self.tantivy.search(&expanded_query, limit * 2)?;

        // 2. Dense Vector Cosine Similarity Search (skip mismatched dimensions)
        let dense_hits: Vec<ScoredDocument> = if let Some(q_vec) = query_vector {
            let mut vector_scores: Vec<(usize, f64)> = self
                .vectors
                .iter()
                .enumerate()
                .filter(|(_, rec)| rec.embedding.len() == q_vec.len() && !q_vec.is_empty())
                .map(|(idx, rec)| {
                    let sim = cosine_similarity(q_vec, &rec.embedding);
                    (idx, sim as f64)
                })
                .collect();

            vector_scores
                .sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal));

            vector_scores
                .into_iter()
                .take(limit * 2)
                .map(|(idx, score)| {
                    let rec = &self.vectors[idx];
                    ScoredDocument {
                        id: rec.doc_id.clone(),
                        title: rec.title.clone(),
                        content: rec.text.clone(),
                        source_path: rec.source_path.clone(),
                        page: rec.page,
                        score,
                    }
                })
                .collect()
        } else {
            Vec::new()
        };

        // 3. Knowledge Graph Context Expansion
        let graph_hits = self.find_graph_relevant_nodes(query, limit)?;

        // 4. Combine via Reciprocal Rank Fusion (k = 60.0)
        let fused_docs = ReciprocalRankFusion::fuse(dense_hits, tantivy_hits, graph_hits, 60.0);

        // 5. Enrich top results with graph relations
        let mut results = Vec::new();
        for doc in fused_docs.into_iter().take(limit) {
            let neighbors = self.get_graph_neighbors(&doc.id).unwrap_or_default();
            results.push(HybridSearchResult {
                doc_id: doc.id,
                title: doc.title,
                rrf_score: doc.score,
                source_path: doc.source_path,
                excerpt: doc.content,
                page: doc.page,
                graph_neighbors: neighbors,
            });
        }

        Ok(results)
    }

    fn find_graph_relevant_nodes(
        &self,
        query: &str,
        limit: usize,
    ) -> Result<Vec<ScoredDocument>, HybridError> {
        if !self.knowledge_db_path.exists() {
            return Ok(Vec::new());
        }

        let conn = Connection::open(&self.knowledge_db_path)?;
        let mut stmt = conn.prepare(
            "SELECT entity_id, canonical_title, summary, relative_path FROM entities WHERE canonical_title LIKE ?1 OR summary LIKE ?1 LIMIT ?2",
        )?;

        let pattern = format!("%{}%", query);
        let rows = stmt.query_map([&pattern, &limit.to_string()], |row| {
            let id: String = row.get(0)?;
            let title: String = row.get(1)?;
            let summary: String = row.get(2)?;
            let rel_path: String = row.get(3)?;
            Ok((id, title, summary, rel_path))
        })?;

        let mut ranked = Vec::new();
        for row in rows.flatten() {
            ranked.push(ScoredDocument {
                id: row.0,
                title: row.1,
                content: row.2,
                source_path: if row.3.is_empty() {
                    "knowledge_graph.sqlite".to_string()
                } else {
                    row.3
                },
                page: None,
                score: 1.0,
            });
        }

        Ok(ranked)
    }

    fn get_graph_neighbors(&self, entity_id: &str) -> Result<Vec<String>, HybridError> {
        if !self.knowledge_db_path.exists() {
            return Ok(Vec::new());
        }

        let conn = Connection::open(&self.knowledge_db_path)?;
        let mut stmt = conn.prepare(
            "SELECT target_entity_id, relation_type FROM relationships WHERE source_entity_id = ?1 LIMIT 10",
        )?;

        let rows = stmt.query_map([entity_id], |row| {
            let target: String = row.get(0)?;
            let rel: String = row.get(1)?;
            Ok(format!("{}: {}", rel, target))
        })?;

        let mut neighbors = Vec::new();
        for r in rows.flatten() {
            neighbors.push(r);
        }

        Ok(neighbors)
    }
}

fn cosine_similarity(a: &[f32], b: &[f32]) -> f32 {
    if a.len() != b.len() || a.is_empty() {
        return 0.0;
    }
    let mut dot = 0.0;
    let mut norm_a = 0.0;
    let mut norm_b = 0.0;

    for (x, y) in a.iter().zip(b.iter()) {
        dot += x * y;
        norm_a += x * x;
        norm_b += y * y;
    }

    if norm_a <= 0.0 || norm_b <= 0.0 {
        0.0
    } else {
        dot / (norm_a.sqrt() * norm_b.sqrt())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn test_hybrid_search_end_to_end() {
        let temp = tempdir().unwrap();
        let theater_root = temp.path().join(".dramatis");
        let index_dir = theater_root.join("04_index");
        std::fs::create_dir_all(&index_dir).unwrap();

        let mut engine = HybridSearchEngine::open_or_create(&index_dir, &theater_root).unwrap();

        engine
            .upsert_graph_entity(
                "covenant_doissetep",
                "Doissetep Hermetic Covenant",
                "lieux",
                "/01_wiki/lieux/doissetep.md",
                "Famous Hermetic Covenant in the Pyrenees",
            )
            .unwrap();
        engine
            .upsert_graph_entity(
                "magus_tremere",
                "Magus Tremere",
                "pnj",
                "/01_wiki/pnj/tremere.md",
                "Archmage of House Tremere",
            )
            .unwrap();
        engine
            .add_graph_relationship("covenant_doissetep", "magus_tremere", "allied_with", 1.0)
            .unwrap();

        // Index 2 documents with embeddings
        engine
            .index_document(
                "covenant_doissetep",
                "Doissetep Covenant",
                "Doissetep is a famous Hermetic Covenant perched high in the Pyrenees.",
                "/01_wiki/lieux/doissetep.md",
                Some(42),
                Some(vec![1.0, 0.0, 0.0]),
            )
            .unwrap();

        engine
            .index_document(
                "seattle_matrix",
                "Seattle Grid Matrix",
                "The Seattle grid is buzzing with Renraku IC and deckers.",
                "/01_wiki/concepts/seattle.md",
                None,
                Some(vec![0.0, 1.0, 0.0]),
            )
            .unwrap();

        // Query with query vector pointing to Doissetep
        let results = engine
            .search_hybrid("Pyrenees Hermetic", Some(&[0.9, 0.1, 0.0]), 5)
            .unwrap();

        assert!(!results.is_empty());
        assert_eq!(results[0].doc_id, "covenant_doissetep");
        assert_eq!(results[0].title, "Doissetep Covenant");
        assert_eq!(results[0].page, Some(42));
        assert!(results[0]
            .graph_neighbors
            .contains(&"allied_with: magus_tremere".to_string()));

        // Reopen engine to verify SQLite binary vector persistence + dimension mismatch safety
        drop(engine);
        let reopened = HybridSearchEngine::open_or_create(&index_dir, &theater_root).unwrap();
        assert_eq!(reopened.vectors.len(), 2);
        let mismatch_results = reopened
            .search_hybrid("Pyrenees", Some(&[1.0, 0.0]), 5)
            .unwrap();
        assert!(!mismatch_results.is_empty());
    }

    #[test]
    fn test_chunk_metadata_roundtrip_and_neighbor_texts() {
        let temp = tempdir().unwrap();
        let theater_root = temp.path().join(".dramatis");
        let index_dir = theater_root.join("04_index");
        std::fs::create_dir_all(&index_dir).unwrap();

        let mut engine = HybridSearchEngine::open_or_create(&index_dir, &theater_root).unwrap();
        let batch = vec![
            (
                HybridBatchDoc {
                    doc_id: "sr6_p94_c1".to_string(),
                    title: "Technomancien (stats)".to_string(),
                    body: "METATYPE : NAIN CON 4 AGI 2 REA 2 FOR 2 VOL 7".to_string(),
                    source_path: "00_sources/sr6_01.pdf".to_string(),
                    page: Some(94),
                    embedding: Some(vec![0.8, 0.2]),
                },
                HybridChunkMetadata {
                    parent_id: Some("sec_technomancien".to_string()),
                    section_heading: Some("ARCHÉTYPES // TECHNOMANCIEN".to_string()),
                    document_type: Some("Livre de règles".to_string()),
                    content_kind: Some("statblock".to_string()),
                    is_house_rule: false,
                    prev_chunk_id: None,
                    next_chunk_id: Some("sr6_p94_c2".to_string()),
                },
            ),
            (
                HybridBatchDoc {
                    doc_id: "sr6_p94_c2".to_string(),
                    title: "Technomancien (desc)".to_string(),
                    body: "La Matrice est presque omniprésente pour le technomancien.".to_string(),
                    source_path: "00_sources/sr6_01.pdf".to_string(),
                    page: Some(94),
                    embedding: Some(vec![0.7, 0.3]),
                },
                HybridChunkMetadata {
                    parent_id: Some("sec_technomancien".to_string()),
                    section_heading: Some("ARCHÉTYPES // TECHNOMANCIEN".to_string()),
                    document_type: Some("Livre de règles".to_string()),
                    content_kind: Some("prose".to_string()),
                    is_house_rule: false,
                    prev_chunk_id: Some("sr6_p94_c1".to_string()),
                    next_chunk_id: None,
                },
            ),
        ];

        engine
            .index_documents_batch_with_metadata(&batch, "bge-m3")
            .unwrap();
        drop(engine);

        let reopened = HybridSearchEngine::open_or_create(&index_dir, &theater_root).unwrap();
        let rec1 = reopened
            .vectors
            .iter()
            .find(|v| v.doc_id == "sr6_p94_c1")
            .unwrap();
        assert_eq!(rec1.content_kind.as_deref(), Some("statblock"));
        assert_eq!(
            rec1.section_heading.as_deref(),
            Some("ARCHÉTYPES // TECHNOMANCIEN")
        );

        let (prev1, next1) = reopened.get_neighbor_texts("sr6_p94_c1");
        assert!(prev1.is_none());
        assert!(next1.unwrap().contains("technomancien"));

        let (prev2, next2) = reopened.get_neighbor_texts("sr6_p94_c2");
        assert!(prev2.unwrap().contains("METATYPE : NAIN"));
        assert!(next2.is_none());
    }
}
