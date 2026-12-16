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
    Ok(())
}

fn load_vectors_from_sqlite(db_path: &Path) -> Result<Vec<VectorEmbeddingRecord>, HybridError> {
    let conn = Connection::open(db_path)?;
    let mut stmt = conn.prepare(
        "SELECT doc_id, title, text, source_path, page, model_id, vector_blob FROM chunk_embeddings",
    )?;
    let rows = stmt.query_map([], |row| {
        let blob: Vec<u8> = row.get(6)?;
        let page_opt: Option<i64> = row.get(4)?;
        Ok(VectorEmbeddingRecord {
            doc_id: row.get(0)?,
            title: row.get(1)?,
            text: row.get(2)?,
            source_path: row.get(3)?,
            page: page_opt.and_then(|p| u32::try_from(p).ok()),
            model_id: row.get(5)?,
            embedding: decode_f32_blob(&blob),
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
                    INSERT INTO chunk_embeddings (doc_id, title, text, source_path, page, model_id, dimensions, vector_blob, updated_at)
                    VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, strftime('%s','now'))
                    ON CONFLICT(doc_id) DO UPDATE SET
                        title = excluded.title,
                        text = excluded.text,
                        source_path = excluded.source_path,
                        page = excluded.page,
                        model_id = excluded.model_id,
                        dimensions = excluded.dimensions,
                        vector_blob = excluded.vector_blob,
                        updated_at = strftime('%s','now')
                    "#,
                )?;

                for d in docs {
                    if let Some(emb) = &d.embedding {
                        if emb.is_empty() {
                            continue;
                        }
                        let preview: String = d.body.chars().take(400).collect();
                        let blob = encode_f32_blob(emb);
                        let page_i64 = d.page.map(|p| p as i64);
                        stmt.execute(params![
                            d.doc_id,
                            d.title,
                            preview,
                            d.source_path,
                            page_i64,
                            embedding_model_id,
                            emb.len() as i64,
                            blob,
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
                        });
                    }
                }
            }
            tx.commit()?;
        }

        Ok(docs.len())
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
}
