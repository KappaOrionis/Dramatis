use serde::Deserialize;
use serde_json::json;
use std::collections::HashMap;
use std::time::Instant;

use dramatis_core::{EpistemicFilter, Role, SourceTagRegistry, SourceTagsCatalog};
use dramatis_gateway::{ChatMessage, ModelProfile, SouffleurClient};
use dramatis_ingest::PdfDocParser;
use dramatis_rag::{ArchivistAgent, Citation, HybridSearchEngine, LexiconEngine};

use crate::config::{ConfigRegistry, LanguagePolicy};
use crate::error::OrchestratorError;
use crate::trace::StepTrace;
use crate::validation::{normalize_path, ValidationPipeline};
use crate::workflows::{elapsed_ms, WorkflowOutcome, WorkflowRuntimeInput};

type CandidateSnippet = (usize, String, Option<u32>, Option<usize>, String);

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(default)]
pub struct ArchivistTurn {
    pub role: String,
    pub content: String,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(default)]
pub struct ArchivistInput {
    pub query: String,
    pub selected_sources: Option<Vec<String>>,
    pub required_tags: Option<Vec<String>>,
    pub preferred_model: Option<String>,
    pub conversation_history: Vec<ArchivistTurn>,
    pub rolling_summary: Option<String>,
    pub active_entities: Vec<String>,
    pub deep_mode: bool,
    pub reasoning_mode: Option<String>,
}

/// WF-01 (`dramatis.archivist`): Canonical read-only RAG search & citation-verified synthesis.
pub async fn run(ctx: &WorkflowRuntimeInput<'_>) -> Result<WorkflowOutcome, OrchestratorError> {
    let input: ArchivistInput = serde_json::from_value(ctx.input_payload.clone())
        .map_err(|e| OrchestratorError::InvalidConfig(format!("Entrée WF-01 invalide: {}", e)))?;

    let mut steps = Vec::new();
    let mut retrieved_sources: Vec<(String, String)> = Vec::new();
    let mut tools_used = vec![
        "Tantivy BM25 Full-text Search".to_string(),
        "Knowledge Graph RRF".to_string(),
        "Section Scanner with Line-accurate Indexing".to_string(),
        "Source Tag Semantic Router".to_string(),
    ];

    let effective_mode = input
        .reasoning_mode
        .as_deref()
        .map(|s| s.trim().to_ascii_lowercase())
        .filter(|s| matches!(s.as_str(), "fast" | "deep" | "expert"))
        .unwrap_or_else(|| {
            if input.deep_mode {
                "deep".to_string()
            } else {
                "fast".to_string()
            }
        });
    let is_expert = effective_mode == "expert";
    let is_deep_or_expert = is_expert || effective_mode == "deep";
    let q_folded_early = fold_diacritics(&input.query);
    let is_list_query = q_folded_early.contains("liste")
        || q_folded_early.contains("combien")
        || q_folded_early.contains("nombre")
        || q_folded_early.contains("tous les")
        || q_folded_early.contains("toutes les")
        || q_folded_early.contains("quels sont")
        || q_folded_early.contains("quelles sont")
        || q_folded_early.contains("exhaustif");

    let base_top_k = ctx
        .agent_config
        .workflow_params
        .get("top_k_chunks")
        .and_then(|v| v.as_u64())
        .unwrap_or(4)
        .clamp(1, 12) as usize;
    let top_k = if is_expert || is_list_query {
        12
    } else if is_deep_or_expert {
        base_top_k.max(10).clamp(1, 12)
    } else {
        base_top_k
    };
    let silence_threshold = ctx
        .agent_config
        .workflow_params
        .get("silence_threshold")
        .and_then(|v| v.as_u64())
        .unwrap_or(1) as usize;

    // Step 0: Contextual multi-turn query rewriting (resolve pronouns & active entities from prior turns)
    let t0 = Instant::now();
    let (mut effective_query, mut was_rewritten) =
        rewrite_query_with_history(&input.query, &input.conversation_history);
    if !was_rewritten && !input.active_entities.is_empty() {
        let q_words: Vec<String> = input
            .query
            .split(|c: char| !c.is_alphanumeric() && c != '\'')
            .filter(|w| !w.is_empty())
            .map(|w| w.to_lowercase())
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
        let mentions_active = input.active_entities.iter().any(|ent| {
            let ent_low = ent.to_lowercase();
            let first = ent_low.split_whitespace().next().unwrap_or("");
            !first.is_empty() && q_words.iter().any(|w| w == first)
        });
        if (has_pronoun || q_words.len() <= 8) && !mentions_active {
            effective_query = format!("{} {}", input.query, input.active_entities.join(" "));
            was_rewritten = true;
        }
    }
    if was_rewritten {
        tools_used.push("Contextual Multi-Turn Query Rewriter".to_string());
        steps.push(StepTrace {
            step_id: "contextual_query_rewrite".to_string(),
            name: "Réécriture contextuelle multi-tours".to_string(),
            status: "completed".to_string(),
            duration_ms: elapsed_ms(&t0),
            summary: format!("Requête enrichie : '{}'", effective_query),
            metadata: json!({ "original_query": input.query, "effective_query": effective_query }),
        });
    }

    // Step 1: Query analysis & bilingual expansion
    let t1 = Instant::now();
    let query_lang = ValidationPipeline::detect_language(&input.query);
    let raw_terms = extract_meaningful_terms(&effective_query);
    let phrase_bigrams: Vec<String> = raw_terms
        .windows(2)
        .map(|w| format!("{} {}", w[0], w[1]))
        .collect();
    let mut query_terms = if ctx.workflow_config.is_step_enabled("query_analysis") {
        let mut expanded = raw_terms.clone();
        // Expand via theater lexicon.yaml if present
        let lexicon_path = ctx.theater_root.join("lexicon.yaml");
        if lexicon_path.exists() {
            if let Ok(lex) = LexiconEngine::from_file(&lexicon_path) {
                expanded.extend(
                    lex.expand_query(&effective_query)
                        .into_iter()
                        .map(|t| fold_diacritics(&t)),
                );
            }
        }
        // Built-in RPG bilingual expansions
        for term in &raw_terms {
            match term.as_str() {
                "regles" | "règles" | "regle" | "règle" => {
                    expanded.extend(["rule", "rules", "mechanic"].map(str::to_string));
                }
                "cadre" | "univers" | "monde" => {
                    expanded.extend(
                        [
                            "setting",
                            "mythic",
                            "europe",
                            "background",
                            "world",
                            "medieval",
                            "magic",
                            "saga",
                            "covenant",
                        ]
                        .map(str::to_string),
                    );
                }
                "personnage" | "personnages" | "joueur" | "joueurs" | "rôle" | "role" => {
                    expanded.extend(
                        [
                            "character",
                            "characters",
                            "player",
                            "players",
                            "magus",
                            "companion",
                            "grog",
                        ]
                        .map(str::to_string),
                    );
                }
                "maison" | "maisons" => {
                    expanded.extend(["house", "houses", "lineage"].map(str::to_string));
                }
                "mage" | "mages" | "magicien" | "magiciens" => {
                    expanded.extend(["magus", "magi", "wizard"].map(str::to_string));
                }
                "sort" | "sorts" | "emblematiques" | "emblématiques" | "grimoire" => {
                    expanded.extend(
                        [
                            "spell",
                            "spells",
                            "spells known",
                            "grimoire",
                            "formulaic",
                            "ritual",
                        ]
                        .map(str::to_string),
                    );
                }
                "vertu" | "vertus" | "vice" | "vices" => {
                    expanded.extend(["virtue", "virtues", "flaw", "flaws"].map(str::to_string));
                }
                "competence" | "compétence" | "competences" | "compétences" => {
                    expanded.extend(["ability", "abilities"].map(str::to_string));
                }
                "liste" | "exhaustif" | "officielle" | "officiel" => {
                    expanded.extend(["contents", "chapter", "magi"].map(str::to_string));
                }
                _ => {}
            }
        }
        steps.push(StepTrace {
            step_id: "query_analysis".to_string(),
            name: "Analyse de requête & expansion bilingue".to_string(),
            status: "completed".to_string(),
            duration_ms: elapsed_ms(&t1),
            summary: format!("Langue='{}', {} termes indexés", query_lang, expanded.len()),
            metadata: json!({ "language": query_lang, "terms_count": expanded.len() }),
        });
        expanded
    } else {
        steps.push(StepTrace {
            step_id: "query_analysis".to_string(),
            name: "Analyse de requête & expansion bilingue".to_string(),
            status: "skipped".to_string(),
            duration_ms: 0,
            summary: "Étape désactivée par configuration workflow".to_string(),
            metadata: json!({}),
        });
        extract_meaningful_terms(&effective_query)
    };
    query_terms.sort();
    query_terms.dedup();

    // Step 2: Hybrid Retrieval + Epistemic Sanitization + Tag Semantic Routing + Section Scan
    let t2 = Instant::now();
    let tag_catalog = SourceTagRegistry::load(&ctx.theater_root);
    let intent_tags = detect_query_intent_tags(&effective_query);
    let mut citations: Vec<Citation> = Vec::new();
    let mut matched_excerpts: Vec<String> = Vec::new();

    if ctx.workflow_config.is_step_enabled("hybrid_retrieval") && !effective_query.trim().is_empty()
    {
        let index_dir = ctx.theater_root.join("04_index");
        let query_vector: Option<Vec<f32>> = if let Some(wr) = ctx.theater_root.parent() {
            let embed_cfg = ConfigRegistry::load_global_providers(wr).llamacpp_embeddings;
            if embed_cfg.enabled && !embed_cfg.base_url.trim().is_empty() {
                let embed_client = SouffleurClient::new(true);
                let q_inputs = vec![effective_query.clone()];
                match tokio::time::timeout(
                    std::time::Duration::from_millis(2500),
                    embed_client.embed(&embed_cfg.base_url, &embed_cfg.model_id, &q_inputs),
                )
                .await
                {
                    Ok(Ok(mut vecs)) if !vecs.is_empty() && !vecs[0].is_empty() => {
                        Some(vecs.remove(0))
                    }
                    _ => None,
                }
            } else {
                None
            }
        } else {
            None
        };

        if let Ok(engine) = HybridSearchEngine::open_or_create(&index_dir, &ctx.theater_root) {
            let fetch_limit = if input
                .selected_sources
                .as_ref()
                .is_some_and(|s| !s.is_empty())
            {
                top_k.max(4) * 5
            } else {
                top_k.max(4)
            };
            if let Ok(hits) =
                engine.search_hybrid(&effective_query, query_vector.as_deref(), fetch_limit)
            {
                for h in hits {
                    let norm_src = normalize_path(&h.source_path);
                    let src_file_name = std::path::Path::new(&norm_src)
                        .file_name()
                        .and_then(|s| s.to_str())
                        .unwrap_or(&norm_src);
                    if !source_allowed_by_tags(
                        &tag_catalog,
                        ctx.role,
                        src_file_name,
                        &input.required_tags,
                    ) {
                        continue;
                    }
                    if let Some(allowed) = &input.selected_sources {
                        if !allowed.is_empty()
                            && !allowed.iter().any(|src| {
                                let ns = normalize_path(src);
                                norm_src.contains(&ns) || ns.contains(&norm_src)
                            })
                        {
                            continue;
                        }
                    }
                    let sanitized = EpistemicFilter::sanitize_markdown(&h.excerpt, ctx.role, None);
                    if !sanitized.trim().is_empty() {
                        retrieved_sources.push((norm_src.clone(), sanitized.clone()));
                        citations.push(Citation::new(&norm_src, h.page, &sanitized));
                        matched_excerpts.push(sanitized);
                    }
                }
            }
        }

        // Line-accurate paragraph scan across 00_sources/ and 01_wiki/ for precision
        if !query_terms.is_empty() {
            let mut candidate_snippets: Vec<CandidateSnippet> = Vec::new();
            let q_lower = fold_diacritics(&input.query);
            let has_maisons_query = q_lower.contains("maison")
                || q_lower.contains("house")
                || q_lower.contains("hermes");
            let has_combat_query = q_lower.contains("combat")
                || q_lower.contains("guerre")
                || q_lower.contains("martial")
                || q_lower.contains("combattant");
            let has_spell_query = q_lower.contains("sort") || q_lower.contains("spell");
            let deprioritize_statblocks = !(q_lower.contains("stat")
                || q_lower.contains("personnage")
                || q_lower.contains("pnj")
                || q_lower.contains("creature")
                || q_lower.contains("monstre")
                || q_lower.contains("fiche")
                || q_lower.contains("profil")
                || q_lower.contains("archetype"));

            scan_directory_snippets(
                &ctx.theater_root.join("00_sources"),
                "00_sources",
                ctx.role,
                &input.selected_sources,
                &input.required_tags,
                Some(&tag_catalog),
                &intent_tags,
                &raw_terms,
                &query_terms,
                &phrase_bigrams,
                has_maisons_query,
                has_combat_query,
                has_spell_query,
                deprioritize_statblocks,
                false,
                &mut candidate_snippets,
            );
            scan_personae_snippets(
                &ctx.theater_root.join("03_personae"),
                ctx.role,
                &raw_terms,
                &query_terms,
                &phrase_bigrams,
                &mut candidate_snippets,
            );
            scan_wiki_snippets(
                &ctx.theater_root.join("01_wiki"),
                ctx.role,
                &raw_terms,
                &query_terms,
                &phrase_bigrams,
                has_spell_query,
                deprioritize_statblocks,
                &mut candidate_snippets,
            );

            if !intent_tags.contains(&"sheets_aids") {
                let has_non_sheet = candidate_snippets.iter().any(|(_, rel_path, _, _, _)| {
                    let fname = std::path::Path::new(rel_path)
                        .file_name()
                        .and_then(|s| s.to_str())
                        .unwrap_or(rel_path);
                    !SourceTagRegistry::tags_for_file(&tag_catalog, fname)
                        .iter()
                        .any(|t| t == "sheets_aids")
                });
                if has_non_sheet {
                    candidate_snippets.retain(|(_, rel_path, _, _, _)| {
                        let fname = std::path::Path::new(rel_path)
                            .file_name()
                            .and_then(|s| s.to_str())
                            .unwrap_or(rel_path);
                        !SourceTagRegistry::tags_for_file(&tag_catalog, fname)
                            .iter()
                            .any(|t| t == "sheets_aids")
                    });
                }
            }

            candidate_snippets.sort_by_key(|b| std::cmp::Reverse(b.0));

            if !candidate_snippets.is_empty() {
                let hybrid_fallback: Vec<(Citation, String)> = citations
                    .drain(..)
                    .zip(matched_excerpts.drain(..))
                    .collect();
                let best_score = candidate_snippets
                    .iter()
                    .filter(|(_, p, _, _, _)| {
                        !p.starts_with("03_personae/") && !p.starts_with("01_wiki/")
                    })
                    .map(|x| x.0)
                    .max()
                    .unwrap_or(candidate_snippets[0].0);
                let effective_limit = if is_list_query { top_k.max(12) } else { top_k };
                let min_score = if is_list_query {
                    (best_score / 3).max(silence_threshold)
                } else if best_score >= 15 {
                    (best_score / 2).max(silence_threshold)
                } else {
                    (best_score / 3).max(silence_threshold)
                };
                let mut seen_keys = std::collections::HashSet::new();
                let mut seen_pages = std::collections::HashSet::new();
                for (score, rel_path, page_no, line_no, snippet) in candidate_snippets {
                    if score < min_score || citations.len() >= effective_limit {
                        continue;
                    }
                    if is_list_query {
                        if let Some(pg) = page_no {
                            if !seen_pages.insert((rel_path.clone(), pg)) {
                                continue;
                            }
                        }
                    }
                    if !seen_keys.insert((rel_path.clone(), line_no)) {
                        continue;
                    }
                    if !citations.iter().any(|c| c.snippet == snippet) {
                        let resolved_page = if rel_path.to_ascii_lowercase().ends_with(".pdf") {
                            page_no.or(Some(1))
                        } else {
                            page_no
                        };
                        retrieved_sources.push((rel_path.clone(), snippet.clone()));
                        citations.push(Citation::with_line(
                            &rel_path,
                            resolved_page,
                            line_no,
                            &snippet,
                        ));
                        matched_excerpts.push(snippet);
                    }
                }
                for (cit, exc) in hybrid_fallback {
                    if citations.len() >= effective_limit {
                        break;
                    }
                    if !citations.iter().any(|c| c.snippet == exc) {
                        retrieved_sources.push((cit.source_file.clone(), exc.clone()));
                        citations.push(cit);
                        matched_excerpts.push(exc);
                    }
                }
            } else {
                // Keep hybrid search citations only if they actually match meaningful non-stop-word terms
                citations.retain(|c| {
                    let lower = c.snippet.to_lowercase();
                    let words: std::collections::HashSet<&str> = lower
                        .split(|ch: char| !ch.is_alphanumeric())
                        .filter(|w| !w.is_empty())
                        .collect();
                    let hits = query_terms
                        .iter()
                        .filter(|t| words.contains(t.as_str()))
                        .count();
                    hits >= silence_threshold
                });
                matched_excerpts = citations.iter().map(|c| c.snippet.clone()).collect();
            }
        }

        if is_expert {
            let t_plan = Instant::now();
            let sub_queries = plan_expert_subqueries(ctx, &effective_query, &input).await;
            tools_used.push("Expert Query Planner (Multi-Axis)".to_string());
            steps.push(StepTrace {
                step_id: "query_planner".to_string(),
                name: "Décomposition Expert en sous-requêtes".to_string(),
                status: "completed".to_string(),
                duration_ms: elapsed_ms(&t_plan),
                summary: format!("{} axe(s) : {}", sub_queries.len(), sub_queries.join(" | ")),
                metadata: json!({ "sub_queries": sub_queries }),
            });

            if sub_queries.len() >= 2 {
                let mut expert_citations: Vec<Citation> = Vec::new();
                let mut expert_excerpts: Vec<String> = Vec::new();
                let mut seen_expert = std::collections::HashSet::new();

                for sq in &sub_queries {
                    let sq_raw = extract_meaningful_terms(sq);
                    let sq_bigrams: Vec<String> = sq_raw
                        .windows(2)
                        .map(|w| format!("{} {}", w[0], w[1]))
                        .collect();
                    let mut sq_terms = sq_raw.clone();
                    let lexicon_path = ctx.theater_root.join("lexicon.yaml");
                    if lexicon_path.exists() {
                        if let Ok(lex) = LexiconEngine::from_file(&lexicon_path) {
                            sq_terms.extend(
                                lex.expand_query(sq)
                                    .into_iter()
                                    .map(|t| fold_diacritics(&t)),
                            );
                        }
                    }
                    if sq_terms.is_empty() {
                        continue;
                    }
                    let mut sq_candidates: Vec<CandidateSnippet> = Vec::new();
                    let sq_lower = fold_diacritics(sq);
                    let sq_spell = sq_lower.contains("sort") || sq_lower.contains("spell");
                    let sq_deprio = !(sq_lower.contains("stat")
                        || sq_lower.contains("personnage")
                        || sq_lower.contains("pnj")
                        || sq_lower.contains("fiche")
                        || sq_lower.contains("profil")
                        || sq_lower.contains("archetype"));

                    scan_directory_snippets(
                        &ctx.theater_root.join("00_sources"),
                        "00_sources",
                        ctx.role,
                        &input.selected_sources,
                        &input.required_tags,
                        Some(&tag_catalog),
                        &intent_tags,
                        &sq_raw,
                        &sq_terms,
                        &sq_bigrams,
                        sq_lower.contains("maison") || sq_lower.contains("house"),
                        sq_lower.contains("combat") || sq_lower.contains("guerre"),
                        sq_spell,
                        sq_deprio,
                        false,
                        &mut sq_candidates,
                    );
                    scan_personae_snippets(
                        &ctx.theater_root.join("03_personae"),
                        ctx.role,
                        &sq_raw,
                        &sq_terms,
                        &sq_bigrams,
                        &mut sq_candidates,
                    );
                    scan_wiki_snippets(
                        &ctx.theater_root.join("01_wiki"),
                        ctx.role,
                        &sq_raw,
                        &sq_terms,
                        &sq_bigrams,
                        sq_spell,
                        sq_deprio,
                        &mut sq_candidates,
                    );
                    sq_candidates.sort_by_key(|b| std::cmp::Reverse(b.0));

                    let mut per_file_count: HashMap<String, usize> = HashMap::new();
                    let mut added_for_sq = 0usize;
                    for (_sc, rel_path, page_no, line_no, snippet) in sq_candidates {
                        if added_for_sq >= 4 || expert_citations.len() >= top_k {
                            break;
                        }
                        if rel_path.starts_with("00_sources/") {
                            let cnt = per_file_count.entry(rel_path.clone()).or_insert(0);
                            if *cnt >= 2 {
                                continue;
                            }
                            *cnt += 1;
                        }
                        if !seen_expert.insert((rel_path.clone(), line_no, snippet.clone())) {
                            continue;
                        }
                        let resolved_page = if rel_path.to_ascii_lowercase().ends_with(".pdf") {
                            page_no.or(Some(1))
                        } else {
                            page_no
                        };
                        let tagged_excerpt = format!("[Axe : {}]\n{}", sq, snippet);
                        retrieved_sources.push((rel_path.clone(), tagged_excerpt.clone()));
                        expert_citations.push(Citation::with_line(
                            &rel_path,
                            resolved_page,
                            line_no,
                            &snippet,
                        ));
                        expert_excerpts.push(tagged_excerpt);
                        added_for_sq += 1;
                    }
                }

                if !expert_citations.is_empty() {
                    citations = expert_citations;
                    matched_excerpts = expert_excerpts;
                }
            }
        }

        citations.truncate(top_k);
        let max_excerpts = if is_expert || is_list_query {
            12
        } else if is_deep_or_expert {
            top_k.max(8)
        } else {
            top_k.min(4)
        };
        matched_excerpts.truncate(max_excerpts);

        if is_deep_or_expert && !citations.is_empty() {
            let t_deep = Instant::now();
            let expanded_count = expand_citations_read_lines(
                &ctx.theater_root,
                ctx.role,
                &mut citations,
                &mut matched_excerpts,
                3,
            );
            if expanded_count > 0 {
                tools_used.push("Section Reader (read_lines 40-line window)".to_string());
                steps.push(StepTrace {
                    step_id: "deep_section_expansion".to_string(),
                    name: "Lecture étendue de sections (read_lines)".to_string(),
                    status: "completed".to_string(),
                    duration_ms: elapsed_ms(&t_deep),
                    summary: format!("{} section(s) élargie(s) à 40 lignes", expanded_count),
                    metadata: json!({ "expanded_sections": expanded_count }),
                });
            }
        }

        steps.push(StepTrace {
            step_id: "hybrid_retrieval".to_string(),
            name: "Récupération hybride (Tantivy + Graphe + Scanner)".to_string(),
            status: "completed".to_string(),
            duration_ms: elapsed_ms(&t2),
            summary: format!("{} passage(s) canonique(s) récupéré(s)", citations.len()),
            metadata: json!({ "citations_count": citations.len() }),
        });
    } else {
        steps.push(StepTrace {
            step_id: "hybrid_retrieval".to_string(),
            name: "Récupération hybride (Tantivy + Graphe + Scanner)".to_string(),
            status: "skipped".to_string(),
            duration_ms: 0,
            summary: "Récupération sautée".to_string(),
            metadata: json!({}),
        });
    }

    // Step 3: Relevance Gate & Documentary Silence short-circuit
    let t3 = Instant::now();
    // Fallback for broad summary queries on explicitly selected sources
    if citations.is_empty() {
        if let Some(selected) = &input.selected_sources {
            let q_lower = input.query.to_lowercase();
            let is_summary_query = q_lower.contains("résumé")
                || q_lower.contains("resume")
                || q_lower.contains("synthèse")
                || q_lower.contains("synthese")
                || q_lower.contains("présent")
                || q_lower.contains("present")
                || q_lower.contains("décris")
                || q_lower.contains("decris")
                || q_lower.contains("explique")
                || q_lower.contains("qu'est")
                || q_lower.contains("summary")
                || q_lower.contains("overview")
                || selected.len() <= 3;
            if is_summary_query {
                // Prioritize .md/.txt files first, then PDFs, stopping once we have 3 non-empty excerpts
                let mut ordered: Vec<String> = selected.iter().map(|s| normalize_path(s)).collect();
                ordered.sort_by_key(|p| {
                    if p.ends_with(".md") || p.ends_with(".txt") {
                        0
                    } else {
                        1
                    }
                });
                for norm in ordered {
                    if citations.len() >= 3 {
                        break;
                    }
                    let full = if ctx.theater_root.join(&norm).exists() {
                        ctx.theater_root.join(&norm)
                    } else {
                        ctx.theater_root.join("00_sources").join(&norm)
                    };
                    let text = if full.extension().and_then(|e| e.to_str()) == Some("pdf") {
                        PdfDocParser::extract_text(&full).ok()
                    } else {
                        std::fs::read_to_string(&full).ok()
                    };
                    if let Some(raw) = text {
                        let excerpt: String = raw.chars().take(2400).collect();
                        let sanitized =
                            EpistemicFilter::sanitize_markdown(&excerpt, ctx.role, None);
                        if !sanitized.trim().is_empty() {
                            retrieved_sources.push((norm.clone(), sanitized.clone()));
                            citations.push(Citation::new(&norm, Some(1), &sanitized));
                            matched_excerpts.push(sanitized);
                        }
                    }
                }
            }
        }
    }

    let silence_triggered = citations.is_empty();
    steps.push(StepTrace {
        step_id: "relevance_gate".to_string(),
        name: "Seuil de pertinence & silence documentaire".to_string(),
        status: "completed".to_string(),
        duration_ms: elapsed_ms(&t3),
        summary: if silence_triggered {
            "Aucune preuve canonique -> déclenchement Silence Documentaire".to_string()
        } else {
            format!("Preuves suffisantes ({} citation(s))", citations.len())
        },
        metadata: json!({ "documentary_silence": silence_triggered }),
    });

    // Step 4: Grounded Synthesis via SouffleurClient (respecting strict_local & fallback)
    let t4 = Instant::now();
    let mut model_used: Option<String> = None;
    let mut prompt_preview: Option<String> = None;
    let mut fallback_reason: Option<String> = None;

    let synthesized_answer = if !silence_triggered
        && ctx.workflow_config.is_step_enabled("grounded_synthesis")
    {
        let target_lang = match ctx.agent_config.prompts.language_policy {
            LanguagePolicy::ForceFr => "français",
            LanguagePolicy::ForceEn => "English",
            LanguagePolicy::MatchUserQuery => {
                if query_lang == "en" {
                    "English"
                } else {
                    "français"
                }
            }
        };

        let mut prompt_vars = HashMap::new();
        prompt_vars.insert(
            "theater_name".to_string(),
            ctx.manifest
                .map(|m| m.name.clone())
                .unwrap_or_else(|| ctx.theater_id.to_string()),
        );
        prompt_vars.insert(
            "system_preset".to_string(),
            ctx.manifest
                .map(|m| m.system_id.clone())
                .unwrap_or_else(|| "generic".to_string()),
        );
        prompt_vars.insert("language".to_string(), target_lang.to_string());

        let mut system_prompt = ctx.agent_config.prompts.render_system_prompt(&prompt_vars);
        system_prompt.push_str(&format!(
            "\n\nRÈGLES DE SORTIE STRICTES :\n1. Rédige intégralement ta réponse en {} (traduis systématiquement les passages anglais des extraits si nécessaire).\n2. N'ajoute JAMAIS de mention « Silence documentaire » ni de liste de chemins de fichiers en fin de réponse dès lors que des extraits pertinents sont fournis.\n3. Ne déduis JAMAIS une règle générale ou une compatibilité d'équipement à partir de l'inventaire d'un personnage exemple ou d'un PNJ ; distingue strictement les améliorations dédiées d'un objet des autres implants ou équipements portés par un personnage.\n4. Les règles maisons (`#regle-maison` / `#homebrew` dans `01_wiki/`) priment sur les règles officielles lorsqu'elles s'appliquent, et les fiches de campagne (`03_personae/`) font foi pour les personnages créés dans la campagne.",
            target_lang
        ));
        if is_expert {
            system_prompt.push_str(
                "\n4. MODE EXPERT (MULTI-ÉTAPES) : Synthétise de manière structurée et exhaustive en croisant tous les axes de recherche ([Axe : ...]) et toutes les sources fournies (fiches campagne et manuels officiels).",
            );
        } else if is_deep_or_expert {
            system_prompt.push_str(
                "\n4. MODE APPROFONDI : Croise et synthétise tous les extraits disponibles de manière structurée et détaillée.",
            );
        }
        if let Some(retry_hint) = &ctx.language_retry_hint {
            system_prompt.push_str("\n\nCORRECTION OBLIGATOIRE : ");
            system_prompt.push_str(retry_hint);
        }

        if is_list_query && citations.len() == matched_excerpts.len() && citations.len() >= 2 {
            let mut paired: Vec<(Citation, String)> =
                citations.into_iter().zip(matched_excerpts).collect();
            paired.sort_by(|a, b| {
                a.0.source_file
                    .cmp(&b.0.source_file)
                    .then_with(|| {
                        a.0.page_number
                            .unwrap_or(u32::MAX)
                            .cmp(&b.0.page_number.unwrap_or(u32::MAX))
                    })
                    .then_with(|| {
                        a.0.line_number
                            .unwrap_or(usize::MAX)
                            .cmp(&b.0.line_number.unwrap_or(usize::MAX))
                    })
            });
            let (sorted_cits, sorted_excerpts): (Vec<_>, Vec<_>) = paired.into_iter().unzip();
            citations = sorted_cits;
            matched_excerpts = sorted_excerpts;
        }

        let context_cap = if is_expert || is_deep_or_expert || is_list_query {
            18_000
        } else {
            10_000
        };
        let per_excerpt_cap = (context_cap / matched_excerpts.len().max(1)).max(900);
        let context_block = matched_excerpts
            .iter()
            .map(|e| e.chars().take(per_excerpt_cap).collect::<String>())
            .collect::<Vec<_>>()
            .join("\n\n---\n\n");
        let user_prompt = format!(
            "Extraits des sources canoniques du jeu :\n\"\"\"\n{}\n\"\"\"\n\nQuestion de l'utilisateur : {}\n\nRéponds précisément en {} en t'appuyant strictement sur ces sources :",
            context_block, input.query, target_lang
        );

        prompt_preview = Some(format!(
            "[SYSTEM PROMPT]\n{}\n\n[USER PROMPT]\n{}",
            system_prompt, user_prompt
        ));

        let theater_privacy = ctx.manifest.and_then(|m| m.privacy_mode.as_deref());
        let strict_local = ctx.agent_config.effective_strict_local(theater_privacy);
        let client = SouffleurClient::new(strict_local);

        let mut chosen_model = resolve_model_name(ctx, input.preferred_model.as_deref()).await;
        let providers_opt = ctx
            .theater_root
            .parent()
            .map(ConfigRegistry::load_global_providers);
        let local_base_url = providers_opt.as_ref().map(|p| p.llamacpp.base_url.clone());
        let is_explicit_local_model = input
            .preferred_model
            .as_deref()
            .map(|m| {
                m.starts_with("local_gguf:")
                    || m.contains(".gguf")
                    || m.contains('\\')
                    || m.starts_with("./")
            })
            .unwrap_or(false);

        let cloud_override = if !strict_local {
            if let Some(cloud_id) = chosen_model.strip_prefix("gemini:") {
                providers_opt
                    .as_ref()
                    .filter(|p| {
                        p.gemini
                            .api_key
                            .as_deref()
                            .map(|k| !k.trim().is_empty())
                            .unwrap_or(false)
                    })
                    .map(|p| {
                        (
                            p.gemini.base_url.clone(),
                            p.gemini.api_key.clone(),
                            cloud_id.to_string(),
                        )
                    })
            } else if let Some(cloud_id) = chosen_model.strip_prefix("openrouter:") {
                providers_opt
                    .as_ref()
                    .filter(|p| {
                        p.openrouter
                            .api_key
                            .as_deref()
                            .map(|k| !k.trim().is_empty())
                            .unwrap_or(false)
                    })
                    .map(|p| {
                        (
                            p.openrouter.base_url.clone(),
                            p.openrouter.api_key.clone(),
                            cloud_id.to_string(),
                        )
                    })
            } else {
                None
            }
        } else {
            None
        };

        if let Some(stripped_gguf) = chosen_model.strip_prefix("local_gguf:") {
            chosen_model = format!(".\\llm\\models\\{}", stripped_gguf);
        } else if let Some((_, _, ref cid)) = cloud_override {
            chosen_model = cid.clone();
        }

        let mut profile = ctx.agent_config.model.to_model_profile(Some(chosen_model));
        if let Some((c_base, c_key, _)) = cloud_override {
            profile.base_url = c_base;
            profile.api_key = c_key;
            profile.is_local = false;
            profile.cache_prompt = false;
        } else if is_explicit_local_model {
            profile.base_url = local_base_url
                .clone()
                .unwrap_or_else(|| "http://127.0.0.1:8080/v1".to_string());
            profile.api_key = None;
            profile.is_local = true;
            profile.cache_prompt = true;
        }
        if profile.is_local
            && (profile.model_name.trim().is_empty()
                || profile.model_name.trim() == "default-local-model")
        {
            if let Some(real_local) = discover_local_llama_model(&profile.base_url).await {
                profile.model_name = real_local;
            }
        }
        let mut fallback_profile = ctx
            .agent_config
            .model
            .to_fallback_model_profile(local_base_url.as_deref());
        if fallback_profile.is_local
            && (fallback_profile.model_name.trim().is_empty()
                || fallback_profile.model_name.trim() == "default-local-model")
        {
            if let Some(real_local) = discover_local_llama_model(&fallback_profile.base_url).await {
                fallback_profile.model_name = real_local;
            }
        }
        if is_expert {
            profile.max_tokens = profile.max_tokens.max(4096);
            profile.context_window = profile.context_window.max(16_384);
            fallback_profile.max_tokens = fallback_profile.max_tokens.max(4096);
            fallback_profile.context_window = fallback_profile.context_window.max(16_384);
        } else if is_deep_or_expert {
            profile.max_tokens = profile.max_tokens.max(3072);
            profile.context_window = profile.context_window.max(16_384);
            fallback_profile.max_tokens = fallback_profile.max_tokens.max(3072);
            fallback_profile.context_window = fallback_profile.context_window.max(16_384);
        }
        clamp_local_profile_to_server(&mut profile).await;
        clamp_local_profile_to_server(&mut fallback_profile).await;

        let mut effective_system_prompt = system_prompt.clone();
        if let Some(summary) = input
            .rolling_summary
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            effective_system_prompt
                .push_str("\n\nMÉMOIRE DU FIL DE CONVERSATION (tours précédents) :\n");
            effective_system_prompt.push_str(summary);
        }
        if !input.active_entities.is_empty() {
            effective_system_prompt.push_str("\nENTITÉS ACTIVES DU FIL : ");
            effective_system_prompt.push_str(&input.active_entities.join(", "));
        }
        if profile.is_local
            && !effective_system_prompt
                .trim_start()
                .starts_with("/no_think")
        {
            effective_system_prompt = format!("/no_think\n{}", effective_system_prompt);
        }
        let mut messages = vec![ChatMessage {
            role: "system".to_string(),
            content: effective_system_prompt,
            name: None,
        }];
        let hist_len = input.conversation_history.len();
        let hist_start = hist_len.saturating_sub(12);
        for turn in &input.conversation_history[hist_start..] {
            if !turn.content.trim().is_empty() {
                let r = if turn.role == "user" {
                    "user"
                } else {
                    "assistant"
                };
                messages.push(ChatMessage {
                    role: r.to_string(),
                    content: turn.content.clone(),
                    name: None,
                });
            }
        }
        messages.push(ChatMessage {
            role: "user".to_string(),
            content: user_prompt,
            name: None,
        });

        tools_used.push("LLM Synthesizer (SouffleurClient)".to_string());

        let timeout_ms = if is_expert {
            ctx.agent_config.guardrails.timeout_ms.max(120_000)
        } else if is_deep_or_expert {
            ctx.agent_config.guardrails.timeout_ms.max(90_000)
        } else {
            ctx.agent_config.guardrails.timeout_ms.max(200)
        };
        let llm_timeout = std::time::Duration::from_millis(timeout_ms);
        let answer = match tokio::time::timeout(
            llm_timeout,
            client.complete_chat(&profile, &messages, None),
        )
        .await
        {
            Ok(Ok(text)) if !text.trim().is_empty() => {
                model_used = Some(profile.model_name.clone());
                clean_archivist_answer(&text)
            }
            primary_failure => {
                let primary_err_desc = match primary_failure {
                    Ok(Ok(_)) => "réponse vide du modèle principal".to_string(),
                    Ok(Err(e)) => format!("{}", e),
                    Err(_) => format!("timeout après {} ms", timeout_ms),
                };
                tracing::warn!(
                    model = %profile.model_name,
                    base_url = %profile.base_url,
                    error = %primary_err_desc,
                    "Archivist primary LLM call failed; falling back"
                );
                fallback_reason = Some(format!(
                    "{} : {}",
                    profile.model_name,
                    summarize_llm_error(&primary_err_desc)
                ));
                let same_endpoint = fallback_profile.base_url.trim_end_matches('/')
                    == profile.base_url.trim_end_matches('/')
                    && fallback_profile.model_name == profile.model_name;
                if same_endpoint {
                    model_used = None;
                    build_offline_grounded_summary(&matched_excerpts, target_lang)
                } else {
                    match tokio::time::timeout(
                        llm_timeout,
                        client.complete_chat(&fallback_profile, &messages, None),
                    )
                    .await
                    {
                        Ok(Ok(text)) if !text.trim().is_empty() => {
                            model_used = if fallback_profile.model_name != profile.model_name {
                                Some(format!(
                                    "{} (fallback de {})",
                                    fallback_profile.model_name, profile.model_name
                                ))
                            } else {
                                Some(fallback_profile.model_name.clone())
                            };
                            clean_archivist_answer(&text)
                        }
                        fallback_failure => {
                            let fallback_err_desc = match fallback_failure {
                                Ok(Ok(_)) => "réponse vide du modèle de fallback".to_string(),
                                Ok(Err(e)) => format!("{}", e),
                                Err(_) => format!("timeout après {} ms", timeout_ms),
                            };
                            tracing::warn!(
                                model = %fallback_profile.model_name,
                                base_url = %fallback_profile.base_url,
                                error = %fallback_err_desc,
                                "Archivist fallback LLM call failed; returning grounded offline summary"
                            );
                            model_used = None;
                            build_offline_grounded_summary(&matched_excerpts, target_lang)
                        }
                    }
                }
            }
        };

        steps.push(StepTrace {
            step_id: "grounded_synthesis".to_string(),
            name: "Synthèse LLM contrainte par sources".to_string(),
            status: "completed".to_string(),
            duration_ms: elapsed_ms(&t4),
            summary: format!(
                "Synthèse produite (modèle: {})",
                model_used.as_deref().unwrap_or("fallback")
            ),
            metadata: json!({ "model": model_used }),
        });

        Some(answer)
    } else {
        steps.push(StepTrace {
            step_id: "grounded_synthesis".to_string(),
            name: "Synthèse LLM contrainte par sources".to_string(),
            status: "skipped".to_string(),
            duration_ms: elapsed_ms(&t4),
            summary: if silence_triggered {
                "Synthèse évitée (silence documentaire)".to_string()
            } else {
                "Étape désactivée par configuration".to_string()
            },
            metadata: json!({}),
        });
        None
    };

    // Step 5: Assemble verdict and record citation verification step
    let t5 = Instant::now();
    let max_cit = if is_list_query || is_expert {
        12
    } else if is_deep_or_expert {
        8
    } else {
        5
    };
    let final_citations = match &synthesized_answer {
        Some(ans) if !citations.is_empty() => {
            filter_citations_used_in_answer(citations, ans, &input.query, max_cit)
        }
        _ => citations,
    };
    let mut verdict =
        ArchivistAgent::answer_query(&input.query, final_citations, synthesized_answer.as_deref());
    verdict.model_used = model_used.clone();
    verdict.prompt_used = prompt_preview.clone();
    verdict.tools_used = Some(tools_used);
    verdict.fallback_reason = fallback_reason.clone();

    let output = serde_json::to_value(&verdict)?;
    steps.push(StepTrace {
        step_id: "citation_verifier".to_string(),
        name: "Vérification de provenance des citations".to_string(),
        status: "completed".to_string(),
        duration_ms: elapsed_ms(&t5),
        summary: format!(
            "found_facts={}, documentary_silence={}",
            verdict.found_facts, verdict.documentary_silence
        ),
        metadata: json!({ "citations_verified": verdict.citations.len() }),
    });

    Ok(WorkflowOutcome {
        output,
        steps,
        model_used,
        prompt_preview,
        user_query_text: Some(input.query),
        expected_schema: json!({
            "type": "object",
            "required": ["query", "found_facts", "answer", "citations", "documentary_silence"],
            "properties": {
                "query": { "type": "string" },
                "found_facts": { "type": "boolean" },
                "answer": { "type": "string" },
                "citations": { "type": "array" },
                "documentary_silence": { "type": "boolean" }
            }
        }),
        retrieved_sources,
        ..WorkflowOutcome::default()
    })
}

async fn plan_expert_subqueries(
    ctx: &WorkflowRuntimeInput<'_>,
    query: &str,
    input: &ArchivistInput,
) -> Vec<String> {
    let fallback_parts: Vec<String> = query
        .split(&[',', ';', '?'][..])
        .flat_map(|seg| seg.split(" et "))
        .flat_map(|seg| seg.split(" ainsi que "))
        .map(|s| s.trim().to_string())
        .filter(|s| s.chars().count() >= 4)
        .take(4)
        .collect();

    let theater_privacy = ctx.manifest.and_then(|m| m.privacy_mode.as_deref());
    let strict_local = ctx.agent_config.effective_strict_local(theater_privacy);
    let client = SouffleurClient::new(strict_local);
    let mut model = resolve_model_name(ctx, input.preferred_model.as_deref()).await;
    if model == "default-local-model" || model.trim().is_empty() {
        if let Some(real) = discover_local_llama_model(&ctx.agent_config.model.base_url).await {
            model = real;
        }
    }
    let mut profile = ctx.agent_config.model.to_model_profile(Some(model));
    profile.max_tokens = 256;
    profile.temperature = 0.0;

    let theater_name = ctx
        .manifest
        .map(|m| m.name.as_str())
        .filter(|s| !s.trim().is_empty())
        .unwrap_or(ctx.theater_id);
    let system_id = ctx
        .manifest
        .map(|m| m.system_id.as_str())
        .filter(|s| !s.trim().is_empty())
        .unwrap_or("JdR");
    let prefix = if profile.is_local { "/no_think " } else { "" };
    let sys = format!(
        "{}Contexte de l'univers : {} (système : {}). Décompose la question utilisateur en 2 à 4 sous-requêtes de recherche courtes, distinctes et strictement ancrées dans cet univers (n'invente aucun concept d'un autre univers). Réponds UNIQUEMENT par un tableau JSON de chaînes, ex: [\"sous-requête 1\", \"sous-requête 2\"].",
        prefix, theater_name, system_id
    );
    let msgs = vec![
        ChatMessage {
            role: "system".to_string(),
            content: sys,
            name: None,
        },
        ChatMessage {
            role: "user".to_string(),
            content: query.to_string(),
            name: None,
        },
    ];
    if let Ok(Ok(raw)) = tokio::time::timeout(
        std::time::Duration::from_secs(12),
        client.complete_chat(&profile, &msgs, None),
    )
    .await
    {
        if let (Some(start), Some(end)) = (raw.find('['), raw.rfind(']')) {
            if let Ok(parsed) = serde_json::from_str::<Vec<String>>(&raw[start..=end]) {
                let clean: Vec<String> = parsed
                    .into_iter()
                    .map(|s| s.trim().to_string())
                    .filter(|s| s.chars().count() >= 3)
                    .take(4)
                    .collect();
                if clean.len() >= 2 {
                    return clean;
                }
            }
        }
    }
    if fallback_parts.len() >= 2 {
        fallback_parts
    } else {
        vec![query.to_string()]
    }
}

fn summarize_llm_error(raw: &str) -> String {
    if let Some(brace_idx) = raw.find('{') {
        if let Ok(v) = serde_json::from_str::<serde_json::Value>(&raw[brace_idx..]) {
            let root_err = v.as_array().and_then(|a| a.first()).unwrap_or(&v);
            if let Some(raw_inner) = root_err["error"]["metadata"]["raw"].as_str() {
                if let Ok(inner_v) = serde_json::from_str::<serde_json::Value>(raw_inner) {
                    if let Some(msg) = inner_v["error"]["message"].as_str() {
                        let code = inner_v["error"]["code"]
                            .as_i64()
                            .map(|c| format!("HTTP {} — ", c))
                            .unwrap_or_default();
                        let compact = msg.split_whitespace().collect::<Vec<_>>().join(" ");
                        return format!("{}{}", code, compact).chars().take(240).collect();
                    }
                }
            }
            if let Some(msg) = root_err["error"]["message"].as_str() {
                let code = root_err["error"]["code"]
                    .as_i64()
                    .map(|c| format!("HTTP {} — ", c))
                    .unwrap_or_default();
                let compact = msg.split_whitespace().collect::<Vec<_>>().join(" ");
                return format!("{}{}", code, compact).chars().take(240).collect();
            }
        }
    }
    raw.split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .chars()
        .take(240)
        .collect()
}

async fn discover_local_llama_model(base_url: &str) -> Option<String> {
    let models_url = format!("{}/models", base_url.trim_end_matches('/'));
    if let Ok(client) = reqwest::Client::builder()
        .timeout(std::time::Duration::from_millis(800))
        .build()
    {
        if let Ok(resp) = client.get(&models_url).send().await {
            if let Ok(v) = resp.json::<serde_json::Value>().await {
                if let Some(found) = v["data"].as_array().and_then(|arr| {
                    arr.iter()
                        .filter_map(|m| m["id"].as_str())
                        .find(|id| !id.contains("embed"))
                        .map(str::to_string)
                }) {
                    return Some(found);
                }
            }
        }
    }
    let props = SouffleurClient::new(true)
        .probe_llamacpp_props(base_url)
        .await;
    props.model_id
}

async fn clamp_local_profile_to_server(profile: &mut ModelProfile) {
    if !profile.is_local {
        return;
    }
    let props = SouffleurClient::new(true)
        .probe_llamacpp_props(&profile.base_url)
        .await;
    // llama-server's `default_generation_settings.n_ctx` already reports the per-slot window.
    let slot_ctx = props.n_ctx.unwrap_or(8192);
    let safe_ctx = slot_ctx.saturating_sub(256).max(2048);
    profile.context_window = profile.context_window.min(safe_ctx);
    profile.max_tokens = profile.max_tokens.min(safe_ctx / 3).max(512);
}

async fn resolve_model_name(ctx: &WorkflowRuntimeInput<'_>, preferred: Option<&str>) -> String {
    if let Some(p) = preferred {
        if !p.trim().is_empty() {
            return p.trim().to_string();
        }
    }

    let configured = ctx.agent_config.model.model_id.trim();
    if !configured.is_empty() && configured != "default-local-model" {
        return configured.to_string();
    }

    // Attempt llama.cpp model discovery when running locally (/v1/models then /props)
    if ctx.agent_config.model.is_local() {
        if let Some(found) = discover_local_llama_model(&ctx.agent_config.model.base_url).await {
            return found;
        }
    }

    ctx.agent_config.model.fallback_model_id.clone()
}

fn rewrite_query_with_history(query: &str, history: &[ArchivistTurn]) -> (String, bool) {
    if history.is_empty() {
        return (query.to_string(), false);
    }

    let words: Vec<&str> = query
        .split(|c: char| !c.is_alphanumeric() && c != '\'')
        .filter(|w| !w.is_empty())
        .collect();
    let lower_words: Vec<String> = words.iter().map(|w| w.to_lowercase()).collect();
    let anaphora = [
        "ses", "son", "sa", "leur", "leurs", "il", "elle", "lui", "eux", "celui", "celle", "ce",
        "cette", "ces", "his", "her", "its", "their", "they", "he", "she", "him",
    ];
    let has_anaphora = lower_words.iter().any(|w| anaphora.contains(&w.as_str()));
    if !has_anaphora && words.len() > 6 {
        return (query.to_string(), false);
    }

    let stop_proper = [
        "L'Archiviste",
        "Archiviste",
        "Sources",
        "Source",
        "Silence",
        "Documentaire",
        "Bonjour",
        "Merci",
        "Selon",
        "Pour",
        "Dans",
        "Avec",
        "Sans",
        "Mais",
        "Voici",
        "Cette",
        "Ceci",
        "Quels",
        "Quelles",
        "Quel",
        "Quelle",
        "Comment",
        "Pourquoi",
        "Combien",
        "Les",
        "Des",
        "Une",
        "The",
        "This",
        "That",
        "What",
        "Which",
        "Where",
        "When",
        "How",
        "Ars",
        "Magica",
    ];

    let start = history.len().saturating_sub(4);
    let mut anchor_entities: Vec<String> = Vec::new();
    for turn in history[start..].iter().rev() {
        for token in turn
            .content
            .split(|c: char| !c.is_alphanumeric() && c != '-' && c != '\'')
        {
            let clean = token.trim_matches(|c: char| !c.is_alphanumeric());
            if clean.len() < 3 {
                continue;
            }
            let first = clean.chars().next().unwrap_or('a');
            if first.is_uppercase()
                && !stop_proper.contains(&clean)
                && !lower_words.contains(&clean.to_lowercase())
                && !anchor_entities.contains(&clean.to_string())
            {
                anchor_entities.push(clean.to_string());
                if anchor_entities.len() >= 4 {
                    break;
                }
            }
        }
        if anchor_entities.len() >= 4 {
            break;
        }
    }

    if anchor_entities.is_empty() {
        return (query.to_string(), false);
    }

    (
        format!("{} {}", query.trim(), anchor_entities.join(" ")),
        true,
    )
}

fn expand_citations_read_lines(
    theater_root: &std::path::Path,
    role: Role,
    citations: &mut [Citation],
    matched_excerpts: &mut [String],
    max_expand: usize,
) -> usize {
    let mut expanded_count = 0usize;
    let mut file_cache: HashMap<String, Vec<String>> = HashMap::new();

    for (idx, cit) in citations.iter_mut().enumerate() {
        if expanded_count >= max_expand {
            break;
        }
        let Some(line_no) = cit.line_number else {
            continue;
        };
        if !cit.source_file.ends_with(".md") && !cit.source_file.ends_with(".txt") {
            continue;
        }
        let full_path = theater_root.join(&cit.source_file);
        if !full_path.exists() {
            continue;
        }
        let lines = file_cache
            .entry(cit.source_file.clone())
            .or_insert_with(|| {
                std::fs::read_to_string(&full_path)
                    .map(|txt| txt.lines().map(str::to_string).collect())
                    .unwrap_or_default()
            });
        if lines.is_empty() {
            continue;
        }

        let zero_idx = line_no.saturating_sub(1);
        let start = zero_idx.saturating_sub(10);
        let end = (zero_idx + 30).min(lines.len());
        if end <= start {
            continue;
        }
        let raw_window = lines[start..end].join("\n");
        let sanitized = EpistemicFilter::sanitize_markdown(&raw_window, role, None);
        if sanitized.trim().is_empty() {
            continue;
        }
        cit.snippet = sanitized.clone();
        if idx < matched_excerpts.len() {
            matched_excerpts[idx] = sanitized;
        }
        expanded_count += 1;
    }

    expanded_count
}

fn filter_citations_used_in_answer(
    citations: Vec<Citation>,
    answer: &str,
    query: &str,
    max_keep: usize,
) -> Vec<Citation> {
    if citations.is_empty() {
        return citations;
    }
    let stop_words: std::collections::HashSet<&'static str> = [
        "avec",
        "dans",
        "pour",
        "cette",
        "sont",
        "plus",
        "être",
        "etre",
        "comme",
        "ainsi",
        "selon",
        "extraits",
        "extrait",
        "sources",
        "source",
        "canoniques",
        "canonique",
        "fournis",
        "fournies",
        "mentionne",
        "mentionné",
        "mentionnée",
        "autres",
        "autre",
        "magus",
        "sort",
        "sorts",
        "principal",
        "principaux",
        "notamment",
        "également",
        "egalement",
        "permet",
        "indique",
        "résumé",
        "resume",
        "associe",
        "associé",
        "associée",
        "their",
        "there",
        "these",
        "those",
        "which",
        "where",
        "about",
        "could",
        "would",
        "should",
        "using",
        "trois",
    ]
    .into_iter()
    .collect();

    let query_words: std::collections::HashSet<String> = query
        .to_lowercase()
        .split(|c: char| !c.is_alphanumeric())
        .filter(|w| w.chars().count() >= 4)
        .map(str::to_string)
        .collect();

    let answer_lower = answer.to_lowercase();
    let answer_terms: std::collections::HashSet<String> = answer_lower
        .split(|c: char| !c.is_alphanumeric())
        .filter(|w| w.chars().count() >= 4 && !stop_words.contains(*w) && !query_words.contains(*w))
        .map(str::to_string)
        .collect();

    let mut scored: Vec<(usize, usize, Citation)> = citations
        .into_iter()
        .enumerate()
        .map(|(orig_idx, cit)| {
            let snip_lower = cit.snippet.to_lowercase();
            let snip_words: std::collections::HashSet<&str> = snip_lower
                .split(|c: char| !c.is_alphanumeric())
                .filter(|w| w.chars().count() >= 4)
                .collect();
            let mut overlap = answer_terms
                .iter()
                .filter(|t| snip_words.contains(t.as_str()))
                .count();
            let stem = std::path::Path::new(&cit.source_file)
                .file_stem()
                .and_then(|s| s.to_str())
                .unwrap_or("")
                .to_lowercase();
            if stem.len() >= 6 && answer_lower.contains(stem.trim_start_matches("ars magica 5e - "))
            {
                overlap += 2;
            }
            (overlap, orig_idx, cit)
        })
        .collect();

    scored.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| a.1.cmp(&b.1)));

    let mut kept: Vec<Citation> = scored
        .iter()
        .filter(|(ov, _, _)| *ov >= 2)
        .take(max_keep.max(1))
        .map(|(_, _, c)| c.clone())
        .collect();

    if kept.is_empty() {
        kept = scored.into_iter().take(2).map(|(_, _, c)| c).collect();
    }
    kept
}

fn clean_archivist_answer(raw: &str) -> String {
    let trimmed = raw.trim();
    let stripped = trimmed
        .strip_prefix("```json")
        .or_else(|| trimmed.strip_prefix("```"))
        .map(|s| s.trim())
        .and_then(|s| s.strip_suffix("```"))
        .map(|s| s.trim())
        .unwrap_or(trimmed);

    if stripped.starts_with('{') {
        if let Ok(serde_json::Value::Object(map)) =
            serde_json::from_str::<serde_json::Value>(stripped)
        {
            for key in [
                "answer", "résumé", "resume", "summary", "response", "text", "content",
            ] {
                if let Some(val) = map.get(key).and_then(|v| v.as_str()) {
                    if !val.trim().is_empty() {
                        return val.trim().to_string();
                    }
                }
            }
            if let Some(first_str) = map.values().find_map(|v| v.as_str()) {
                if !first_str.trim().is_empty() {
                    return first_str.trim().to_string();
                }
            }
        }
    }
    trimmed.to_string()
}

fn build_offline_grounded_summary(excerpts: &[String], target_lang: &str) -> String {
    if target_lang == "English" {
        format!(
            "Summary synthesized strictly from available canonical sources:\n{}",
            excerpts.join("\n\n---\n\n")
        )
    } else {
        format!(
            "Synthèse directe issue des extraits canoniques disponibles :\n{}",
            excerpts.join("\n\n---\n\n")
        )
    }
}

fn detect_query_intent_tags(query: &str) -> Vec<&'static str> {
    let q = query.to_lowercase();
    let mut tags = Vec::new();
    if [
        "regle", "règle", "rule", "combat", "jet", "bonus", "malus", "diffic", "mechanic",
    ]
    .iter()
    .any(|kw| q.contains(kw))
    {
        tags.push("rules");
    }
    if [
        "sort",
        "spell",
        "grimoire",
        "equipement",
        "équipement",
        "arme",
        "armure",
        "artefact",
        "gear",
        "cyberware",
        "bioware",
        "cyber",
        "matrice",
        "cyberdeck",
        "drone",
        "véhicule",
        "vehicule",
        "magie",
        "tradition",
    ]
    .iter()
    .any(|kw| q.contains(kw))
    {
        tags.push("grimoire_gear");
    }
    if [
        "bestiaire",
        "monstre",
        "monster",
        "créature",
        "creature",
        "critter",
        "esprit",
        "dragon",
        "bête",
        "bete",
        "faune",
    ]
    .iter()
    .any(|kw| q.contains(kw))
    {
        tags.push("bestiary");
    }
    if [
        "règle maison",
        "regle maison",
        "house rule",
        "homebrew",
        "errata",
        "variante",
    ]
    .iter()
    .any(|kw| q.contains(kw))
    {
        tags.push("house_rules");
    }
    if [
        "pnj",
        "personnage",
        "mage",
        "mages",
        "magi",
        "character",
        "npc",
        "profil",
    ]
    .iter()
    .any(|kw| q.contains(kw))
    {
        tags.push("characters");
    }
    if [
        "scenario",
        "scénario",
        "aventure",
        "adventure",
        "intrigue",
        "campagne",
        "calebais",
    ]
    .iter()
    .any(|kw| q.contains(kw))
    {
        tags.push("scenario");
    }
    if [
        "maison",
        "house",
        "histoire",
        "history",
        "lore",
        "univers",
        "background",
        "ordre",
        "hermes",
    ]
    .iter()
    .any(|kw| q.contains(kw))
    {
        tags.push("background");
    }
    if ["fiche", "feuille", "sheet", "formulaire"]
        .iter()
        .any(|kw| q.contains(kw))
    {
        tags.push("sheets_aids");
    }
    tags
}

fn source_allowed_by_tags(
    catalog: &SourceTagsCatalog,
    role: Role,
    file_name: &str,
    required_tags: &Option<Vec<String>>,
) -> bool {
    if role == Role::Player && SourceTagRegistry::is_gm_only_file(catalog, file_name) {
        return false;
    }
    if let Some(req) = required_tags {
        if !req.is_empty() {
            let file_tags = SourceTagRegistry::tags_for_file(catalog, file_name);
            let normalized_req: Vec<String> = req
                .iter()
                .map(|r| SourceTagRegistry::normalize_tag_id(r))
                .filter(|r| !r.is_empty())
                .collect();
            if !normalized_req.is_empty() && !file_tags.iter().any(|t| normalized_req.contains(t)) {
                return false;
            }
        }
    }
    true
}

#[allow(clippy::too_many_arguments)]
fn read_cached_pdf_page_count(pdf_path: &std::path::Path) -> Option<u32> {
    let meta = std::fs::metadata(pdf_path).ok()?;
    let file_name = pdf_path.file_name()?.to_str()?;
    let sources_dir = pdf_path.parent()?;
    let theater_root = sources_dir.parent()?;
    let cache_file = theater_root
        .join("04_index")
        .join("source_meta_cache")
        .join(format!("{}.{}.json", file_name, meta.len()));
    let raw = std::fs::read_to_string(cache_file).ok()?;
    let v: serde_json::Value = serde_json::from_str(&raw).ok()?;
    v.get("page_count")
        .and_then(|x| x.as_u64())
        .filter(|&n| n > 0)
        .map(|n| n as u32)
}

#[allow(clippy::too_many_arguments)]
fn scan_directory_snippets(
    dir: &std::path::Path,
    prefix: &str,
    role: Role,
    selected_sources: &Option<Vec<String>>,
    required_tags: &Option<Vec<String>>,
    tag_catalog: Option<&SourceTagsCatalog>,
    intent_tags: &[&str],
    raw_terms: &[String],
    query_terms: &[String],
    phrase_bigrams: &[String],
    has_maisons_query: bool,
    has_combat_query: bool,
    has_spell_query: bool,
    deprioritize_statblocks: bool,
    skip_frontmatter: bool,
    out: &mut Vec<CandidateSnippet>,
) {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let file_name = path
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or("")
            .to_string();
        if file_name.starts_with('.') {
            continue;
        }
        let rel_path = format!("{}/{}", prefix, file_name);

        if let Some(catalog) = tag_catalog {
            if !source_allowed_by_tags(catalog, role, &file_name, required_tags) {
                continue;
            }
        }

        if let Some(allowed) = selected_sources {
            if !allowed.is_empty()
                && !allowed.iter().any(|s| {
                    let ns = normalize_path(s);
                    ns == file_name || ns == rel_path
                })
            {
                continue;
            }
        }

        let ext = path
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("")
            .to_lowercase();
        let file_content = if matches!(ext.as_str(), "md" | "txt" | "json" | "yaml" | "yml") {
            std::fs::read_to_string(&path).ok()
        } else if ext == "pdf" {
            PdfDocParser::extract_text(&path).ok()
        } else {
            None
        };

        if let Some(raw_content) = file_content {
            let content = EpistemicFilter::sanitize_markdown(&raw_content, role, None);
            let pdf_page_count = if ext == "pdf" {
                read_cached_pdf_page_count(&path)
            } else {
                None
            };
            let before_len = out.len();
            extract_matching_paragraphs(
                &content,
                &rel_path,
                raw_terms,
                query_terms,
                phrase_bigrams,
                has_maisons_query,
                has_combat_query,
                has_spell_query,
                deprioritize_statblocks,
                skip_frontmatter,
                pdf_page_count,
                out,
            );
            if let Some(catalog) = tag_catalog {
                let file_tags = SourceTagRegistry::tags_for_file(catalog, &file_name);
                let overlap = intent_tags
                    .iter()
                    .filter(|it| file_tags.iter().any(|ft| ft == **it))
                    .count();
                let is_house_rule_tagged = file_tags.iter().any(|t| t == "house_rules");
                let is_sheet_only = file_tags.iter().any(|t| t == "sheets_aids")
                    && !intent_tags.contains(&"sheets_aids");
                for item in &mut out[before_len..] {
                    if overlap > 0 {
                        item.0 += overlap * 8;
                    }
                    if is_house_rule_tagged {
                        item.0 += 45;
                    }
                    if is_sheet_only {
                        item.0 = (item.0 / 2).max(1);
                    }
                }
            }
        }
    }
}

#[allow(clippy::too_many_arguments)]
fn scan_wiki_snippets(
    wiki_dir: &std::path::Path,
    role: Role,
    raw_terms: &[String],
    query_terms: &[String],
    phrase_bigrams: &[String],
    has_spell_query: bool,
    deprioritize_statblocks: bool,
    out: &mut Vec<CandidateSnippet>,
) {
    let before_root = out.len();
    scan_directory_snippets(
        wiki_dir,
        "01_wiki",
        role,
        &None,
        &None,
        None,
        &[],
        raw_terms,
        query_terms,
        phrase_bigrams,
        false,
        false,
        has_spell_query,
        deprioritize_statblocks,
        true,
        out,
    );
    for item in &mut out[before_root..] {
        item.0 += if is_house_rule_snippet(&item.1, &item.4) {
            60
        } else {
            15
        };
    }

    let Ok(cats) = std::fs::read_dir(wiki_dir) else {
        return;
    };
    for cat in cats.flatten() {
        if cat.path().is_dir() {
            let cat_name = cat.file_name().to_string_lossy().to_string();
            let prefix = format!("01_wiki/{}", cat_name);
            let before_cat = out.len();
            scan_directory_snippets(
                &cat.path(),
                &prefix,
                role,
                &None,
                &None,
                None,
                &[],
                raw_terms,
                query_terms,
                phrase_bigrams,
                false,
                false,
                has_spell_query,
                deprioritize_statblocks,
                true,
                out,
            );
            for item in &mut out[before_cat..] {
                item.0 += if is_house_rule_snippet(&item.1, &item.4) {
                    60
                } else {
                    15
                };
            }
        }
    }
}

fn is_house_rule_snippet(rel_path: &str, snippet: &str) -> bool {
    let path_folded = fold_diacritics(rel_path);
    let snip_folded = fold_diacritics(snippet);
    path_folded.starts_with("01_wiki/regles")
        || path_folded.starts_with("01_wiki/homebrew")
        || path_folded.contains("regle-maison")
        || path_folded.contains("regles-maisons")
        || path_folded.contains("regle_maison")
        || path_folded.contains("regles_maisons")
        || path_folded.contains("houserule")
        || path_folded.contains("homebrew")
        || snip_folded.contains("#regle-maison")
        || snip_folded.contains("#regles-maisons")
        || snip_folded.contains("#homebrew")
        || snip_folded.contains("#houserule")
        || snip_folded.contains("regle maison")
        || snip_folded.contains("regles maisons")
}

fn scan_personae_snippets(
    personae_dir: &std::path::Path,
    role: Role,
    raw_terms: &[String],
    query_terms: &[String],
    phrase_bigrams: &[String],
    out: &mut Vec<CandidateSnippet>,
) {
    let Ok(entries) = std::fs::read_dir(personae_dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let file_name = path
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or("")
            .to_string();
        if file_name.starts_with('.') || file_name.ends_with(".psyche.json") {
            continue;
        }
        let rel_path = format!("03_personae/{}", file_name);
        let lower_fname = file_name.to_ascii_lowercase();

        if lower_fname.ends_with(".md") {
            let Ok(raw_content) = std::fs::read_to_string(&path) else {
                continue;
            };
            if role != Role::Gm
                && raw_content
                    .lines()
                    .take(20)
                    .any(|l| l.trim().eq_ignore_ascii_case("gm_only: true"))
            {
                continue;
            }
            let sanitized = EpistemicFilter::sanitize_markdown(&raw_content, role, None);
            if sanitized.trim().is_empty() {
                continue;
            }
            let stem = lower_fname
                .trim_end_matches(".persona.md")
                .trim_end_matches(".md");
            let hay_lower = fold_diacritics(&format!("{} {}", stem, sanitized));
            let name_key = fold_diacritics(stem);
            let (score, has_name_match) = score_campaign_text(
                &hay_lower,
                &name_key,
                raw_terms,
                query_terms,
                phrase_bigrams,
            );
            if score > 0 {
                let boost = if has_name_match { 90 } else { 0 };
                let excerpt = format!("[Fiche Campagne — {}]\n{}", file_name, sanitized.trim());
                out.push((
                    score + boost,
                    rel_path,
                    None,
                    Some(1),
                    excerpt.chars().take(1600).collect(),
                ));
            }
        } else if lower_fname.ends_with(".json") {
            let Ok(raw_json) = std::fs::read_to_string(&path) else {
                continue;
            };
            let Ok(val) = serde_json::from_str::<serde_json::Value>(&raw_json) else {
                continue;
            };
            if role != Role::Gm
                && val
                    .get("gm_only")
                    .and_then(|v| v.as_bool())
                    .unwrap_or(false)
            {
                continue;
            }
            let formatted = format_campaign_json_for_rag(&file_name, &val);
            if formatted.trim().is_empty() {
                continue;
            }
            let stem = lower_fname
                .trim_end_matches(".persona.json")
                .trim_end_matches(".json");
            let entity_name = val["name"].as_str().unwrap_or(stem);
            let hay_lower = fold_diacritics(&format!("{} {} {}", stem, entity_name, formatted));
            let name_key = fold_diacritics(&format!("{} {}", stem, entity_name));
            let (score, has_name_match) = score_campaign_text(
                &hay_lower,
                &name_key,
                raw_terms,
                query_terms,
                phrase_bigrams,
            );
            if score > 0 {
                let boost = if has_name_match { 90 } else { 0 };
                out.push((
                    score + boost,
                    rel_path,
                    None,
                    None,
                    formatted.chars().take(1800).collect(),
                ));
            }
        }
    }
}

fn score_campaign_text(
    hay_lower: &str,
    name_and_stem_lower: &str,
    raw_terms: &[String],
    query_terms: &[String],
    phrase_bigrams: &[String],
) -> (usize, bool) {
    let words: std::collections::HashSet<&str> = hay_lower
        .split(|c: char| !c.is_alphanumeric())
        .filter(|w| !w.is_empty())
        .collect();
    let name_words: std::collections::HashSet<&str> = name_and_stem_lower
        .split(|c: char| !c.is_alphanumeric())
        .filter(|w| !w.is_empty())
        .collect();

    let mut score = 0usize;
    let mut has_name_match = false;
    for term in query_terms {
        if words.contains(term.as_str()) {
            score += 10;
        } else if term.chars().count() >= 4 && hay_lower.contains(term.as_str()) {
            score += 5;
        }
        if name_words.contains(term.as_str())
            || (term.chars().count() >= 4 && name_and_stem_lower.contains(term.as_str()))
        {
            score += 45;
            has_name_match = true;
        }
    }
    for term in raw_terms {
        if term.chars().count() >= 3 && name_words.contains(term.as_str()) {
            score += 20;
            has_name_match = true;
        }
    }
    let norm_hay = hay_lower.split_whitespace().collect::<Vec<_>>().join(" ");
    for bg in phrase_bigrams {
        if norm_hay.contains(bg.as_str()) {
            score += 12;
        }
    }
    (score, has_name_match)
}

fn format_campaign_json_for_rag(file_name: &str, val: &serde_json::Value) -> String {
    if file_name.eq_ignore_ascii_case("alliance.json") {
        let name = val["name"].as_str().unwrap_or("Alliance");
        let season = val["season"].as_str().unwrap_or("");
        let mut lines = vec![format!("[Fiche Campagne — Alliance : {}]", name)];
        if !season.is_empty() {
            lines.push(format!("Saison : {}", season));
        }
        lines.push(serde_json::to_string_pretty(val).unwrap_or_default());
        return lines.join("\n");
    }
    let name = val["name"].as_str().unwrap_or(file_name);
    let kind_raw = val["kind"].as_str().unwrap_or("pc");
    let kind_label = match kind_raw {
        "npc" => "PNJ / Créature",
        _ => "Personnage Joueur (PJ)",
    };
    let mut lines = vec![format!("[Fiche Campagne — {} : {}]", kind_label, name)];
    for (label, key) in [
        ("Maison", "house"),
        ("Archétype", "archetype"),
        ("Alliance", "covenant"),
        ("Description", "description"),
        ("Historique", "background"),
    ] {
        if let Some(s) = val[key].as_str().map(str::trim).filter(|s| !s.is_empty()) {
            lines.push(format!("{} : {}", label, s));
        }
    }
    if let Some(age) = val["age"].as_i64() {
        lines.push(format!("Âge : {}", age));
    }
    if let Some(chars) = val["characteristics"].as_object() {
        let pairs: Vec<String> = chars.iter().map(|(k, v)| format!("{} {}", k, v)).collect();
        if !pairs.is_empty() {
            lines.push(format!("Caractéristiques : {}", pairs.join(", ")));
        }
    }
    if let Some(arts) = val["arts"].as_object() {
        let pairs: Vec<String> = arts.iter().map(|(k, v)| format!("{} {}", k, v)).collect();
        if !pairs.is_empty() {
            lines.push(format!("Arts : {}", pairs.join(", ")));
        }
    }
    if let Some(spells) = val["spells"].as_array() {
        let sp: Vec<String> = spells
            .iter()
            .filter_map(|s| {
                s.as_str().map(str::to_string).or_else(|| {
                    s["name"].as_str().map(|n| {
                        let tech = s["technique"].as_str().unwrap_or("");
                        let form = s["form"].as_str().unwrap_or("");
                        let lvl = s["level"]
                            .as_i64()
                            .map(|l| l.to_string())
                            .unwrap_or_default();
                        if !tech.is_empty() || !form.is_empty() {
                            format!("{} ({} {} {})", n, tech, form, lvl)
                        } else {
                            n.to_string()
                        }
                    })
                })
            })
            .collect();
        if !sp.is_empty() {
            lines.push(format!("Sorts : {}", sp.join(", ")));
        }
    }
    if let Some(sd) = val.get("sheet_data").filter(|v| !v.is_null()) {
        if let Ok(pretty) = serde_json::to_string(sd) {
            lines.push(format!(
                "Données fiche : {}",
                pretty.chars().take(900).collect::<String>()
            ));
        }
    }
    lines.join("\n")
}

fn fold_diacritics(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for ch in s.to_lowercase().chars() {
        match ch {
            'à' | 'â' | 'ä' => out.push('a'),
            'é' | 'è' | 'ê' | 'ë' => out.push('e'),
            'î' | 'ï' => out.push('i'),
            'ô' | 'ö' => out.push('o'),
            'ù' | 'û' | 'ü' => out.push('u'),
            'ç' => out.push('c'),
            'œ' => out.push_str("oe"),
            'æ' => out.push_str("ae"),
            'ÿ' => out.push('y'),
            'ñ' => out.push('n'),
            _ => out.push(ch),
        }
    }
    out
}

fn extract_meaningful_terms(query: &str) -> Vec<String> {
    const STOPWORDS: &[&str] = &[
        "est", "sont", "les", "des", "une", "qui", "que", "quoi", "quel", "quelle", "quels",
        "quelles", "combien", "comment", "pourquoi", "dans", "pour", "avec", "sur", "par", "pas",
        "plus", "tout", "tous", "etre", "avoir", "faire", "son", "ses", "ces", "cette", "cet",
        "aux", "the", "and", "for", "are", "was", "were", "with", "that", "this", "from", "what",
        "which", "how", "why", "into", "their", "these", "those",
    ];
    fold_diacritics(query)
        .split(|c: char| !c.is_alphanumeric())
        .filter(|w| w.len() >= 3 && !STOPWORDS.contains(w))
        .map(str::to_string)
        .collect()
}

#[allow(clippy::too_many_arguments)]
fn extract_matching_paragraphs(
    content: &str,
    rel_path: &str,
    raw_terms: &[String],
    query_terms: &[String],
    phrase_bigrams: &[String],
    has_maisons_query: bool,
    has_combat_query: bool,
    has_spell_query: bool,
    deprioritize_statblocks: bool,
    skip_frontmatter: bool,
    pdf_page_count: Option<u32>,
    out: &mut Vec<CandidateSnippet>,
) {
    let lines: Vec<&str> = content.lines().collect();
    let total_lines = lines.len().max(1);
    let mut current_chunk_lines: Vec<String> = Vec::new();
    let mut current_chunk_chars = 0usize;
    let mut chunk_start_line = 1;
    let mut current_page: Option<u32> = None;
    let mut chunk_start_page: Option<u32> = None;
    let mut current_h1: Option<String> = None;
    let mut current_sub: Option<String> = None;
    let mut chunk_start_heading: Option<String> = None;

    let format_heading_label = |h1: &Option<String>, sub: &Option<String>| -> Option<String> {
        match (h1.as_deref(), sub.as_deref()) {
            (Some(a), Some(b)) if !a.eq_ignore_ascii_case(b) => Some(format!("{} — {}", a, b)),
            (Some(a), _) => Some(a.to_string()),
            (None, Some(b)) => Some(b.to_string()),
            (None, None) => None,
        }
    };

    let mut score_and_push = |chunk_text: &str,
                              start_line: usize,
                              page_opt: Option<u32>,
                              heading_opt: Option<&str>| {
        let clean = chunk_text.trim();
        let min_len = if skip_frontmatter { 15 } else { 20 };
        if clean.len() < min_len || (skip_frontmatter && clean.starts_with("---")) {
            return;
        }
        let lower = fold_diacritics(clean);
        let is_rpg_statblock_or_archetype = lower.contains("metatype")
            || lower.contains("competences")
            || lower.contains("moniteur")
            || lower.contains("priorites")
            || lower.contains("archetype")
            || lower.contains("classe d'armure")
            || lower.contains("points de vie")
            || lower.contains("armor class")
            || lower.contains("characteristics");
        let non_empty_lines = clean
            .lines()
            .filter(|l| !l.trim().is_empty())
            .count()
            .max(1);
        let short_upper_lines = clean
            .lines()
            .filter(|l| {
                l.split_whitespace()
                    .next()
                    .map(|tok| {
                        tok.len() <= 5
                            && tok.chars().all(|c| {
                                c.is_ascii_uppercase() || c.is_ascii_digit() || c == '&' || c == ':'
                            })
                    })
                    .unwrap_or(false)
            })
            .count();
        let is_abbrev_index_noise = !is_rpg_statblock_or_archetype
            && short_upper_lines >= 5
            && short_upper_lines * 10 >= non_empty_lines * 7;
        if lower.contains("trademarks of")
            || lower.contains("all rights reserved")
            || lower.contains("used with permission")
            || lower.contains("copyright ©")
            || lower.contains("isbn ")
            || lower.contains("| **entry** | **page**")
            || clean
                .lines()
                .filter(|l| l.trim_start().starts_with('|') && l.contains("](#"))
                .count()
                >= 3
            || lower.starts_with("sources:\n")
            || lower.starts_with("sources:\r\n")
            || is_abbrev_index_noise
        {
            return;
        }
        let words: std::collections::HashSet<&str> = lower
            .split(|c: char| !c.is_alphanumeric())
            .filter(|w| !w.is_empty())
            .collect();

        let norm_lower = lower.split_whitespace().collect::<Vec<_>>().join(" ");

        const GENERIC_QUERY_WORDS: &[&str] = &[
            "parle",
            "moi",
            "dis",
            "donne",
            "decris",
            "explique",
            "personnage",
            "personnages",
            "pnj",
            "creature",
            "monstre",
            "sort",
            "sorts",
            "regle",
            "regles",
            "liste",
            "stats",
            "fiche",
            "profil",
            "objet",
            "arme",
            "univers",
            "monde",
            "cadre",
            "maison",
            "maisons",
            "forces",
            "force",
            "faiblesses",
            "faiblesse",
            "avantages",
            "avantage",
            "inconvenients",
            "inconvenient",
            "qualites",
            "defauts",
            "officiel",
            "officiels",
            "officielle",
            "officielles",
            "chacun",
            "chacune",
            "principaux",
            "principales",
            "meilleur",
            "meilleurs",
            "comparatif",
            "compare",
            "resume",
            "detaille",
            "nombre",
        ];

        let mut specific_raw_matched = 0usize;
        let mut generic_raw_matched = 0usize;
        for term in raw_terms {
            if words.contains(term.as_str()) {
                if GENERIC_QUERY_WORDS.contains(&term.as_str()) {
                    generic_raw_matched += 1;
                } else {
                    specific_raw_matched += 1;
                }
            }
        }
        let expanded_only_matched = query_terms
            .iter()
            .filter(|term| !raw_terms.contains(*term) && words.contains(term.as_str()))
            .count();

        let mut score = specific_raw_matched * specific_raw_matched * 25
            + generic_raw_matched * 3
            + expanded_only_matched.min(2) * 2;

        for bigram in phrase_bigrams {
            if norm_lower.contains(bigram.as_str()) {
                score += 20;
            }
        }

        if raw_terms
            .iter()
            .any(|t| t == "archetype" || t == "archetypes")
            && (norm_lower.contains("// archetypes") || norm_lower.contains("archetypes //"))
        {
            score += 45;
        }

        if has_spell_query
            && (norm_lower.contains("duree d'incantation")
                || norm_lower.contains("temps d'incantation")
                || norm_lower.contains("casting time")
                || (norm_lower.contains("portee") && norm_lower.contains("composantes")))
        {
            score += 15;
        }

        if deprioritize_statblocks && score > 0 {
            if norm_lower.contains("con agi")
                || norm_lower.contains("competences actives :")
                || norm_lower.contains("moniteur d'etats")
                || norm_lower.contains("classe d'armure")
            {
                score = (score / 3).max(1);
            } else if (norm_lower.contains("capacite")
                || norm_lower.contains("cout")
                || norm_lower.contains("disponibilite"))
                && (norm_lower.contains("essence")
                    || norm_lower.contains("indice")
                    || norm_lower.contains("membre"))
            {
                score += 12;
            }
        }

        if has_maisons_query {
            if lower.contains("twelve houses")
                || lower.contains("houses of hermes")
                || lower.contains("douze maisons")
            {
                score += 15;
            }
            if lower.contains("bjornaer")
                || lower.contains("bonisagus")
                || lower.contains("flambeau")
            {
                score += 10;
            }
        }

        if has_combat_query {
            if lower.contains("flambeau")
                && (lower.contains("combat")
                    || lower.contains("martial")
                    || lower.contains("fire")
                    || lower.contains("knights"))
            {
                score += 40;
            }
            if lower.contains("tremere")
                && (lower.contains("combat magic")
                    || lower.contains("field commander")
                    || lower.contains("certamen"))
            {
                score += 30;
            }
            if lower.contains("combat") || lower.contains("martial") {
                score += 10;
            }
        }

        if lower.contains("open license markdown version")
            || lower.contains("crowdfunding backers")
            || lower.contains("definitive edition the extensively revised")
        {
            score = 0;
        }

        if score > 0 {
            let formatted_snippet = match heading_opt {
                Some(h) if !h.trim().is_empty() && !clean.starts_with('#') => {
                    format!("[Section: {}]\n{}", h.trim(), clean)
                }
                _ => clean.to_string(),
            };
            let snippet: String = formatted_snippet.chars().take(1200).collect();
            let resolved_page = page_opt.or_else(|| {
                pdf_page_count.map(|pc| {
                    let pc_usize = pc.max(1) as usize;
                    let est = ((start_line.saturating_sub(1) * pc_usize) / total_lines) + 1;
                    est.clamp(1, pc_usize) as u32
                })
            });
            out.push((
                score,
                rel_path.to_string(),
                resolved_page,
                Some(start_line),
                snippet,
            ));
        }
    };

    for (line_idx, line) in lines.iter().enumerate() {
        let trimmed = line.trim();
        if let Some(pg) = trimmed
            .strip_prefix("[[PAGE ")
            .and_then(|s| s.strip_suffix("]]"))
            .and_then(|n| n.trim().parse::<u32>().ok())
        {
            if !current_chunk_lines.is_empty() {
                let chunk_text = current_chunk_lines.join("\n");
                score_and_push(
                    &chunk_text,
                    chunk_start_line,
                    chunk_start_page,
                    chunk_start_heading.as_deref(),
                );
                current_chunk_lines.clear();
                current_chunk_chars = 0;
            }
            current_page = Some(pg);
            chunk_start_line = line_idx + 2;
            chunk_start_page = current_page;
            chunk_start_heading = format_heading_label(&current_h1, &current_sub);
            continue;
        }
        if let Some(heading_text) = trimmed
            .strip_prefix("### ")
            .or_else(|| trimmed.strip_prefix("## "))
            .or_else(|| trimmed.strip_prefix("# "))
        {
            let clean_h = heading_text.trim().trim_matches('*').trim();
            let clean_h_lower = clean_h.to_ascii_lowercase();
            let is_noise_heading = clean_h.len() < 2
                || clean_h.len() > 100
                || clean_h_lower == "magi of hermes"
                || clean_h_lower.starts_with("chapter ");
            if !is_noise_heading {
                if trimmed.starts_with("# ") {
                    current_h1 = Some(clean_h.to_string());
                    current_sub = None;
                } else {
                    current_sub = Some(clean_h.to_string());
                }
                if current_chunk_lines.is_empty() {
                    chunk_start_heading = format_heading_label(&current_h1, &current_sub);
                }
            }
        }
        if trimmed.is_empty() {
            if !current_chunk_lines.is_empty() && current_chunk_chars >= 600 {
                let chunk_text = current_chunk_lines.join("\n");
                score_and_push(
                    &chunk_text,
                    chunk_start_line,
                    chunk_start_page,
                    chunk_start_heading.as_deref(),
                );
                current_chunk_chars = retain_tail_overlap(&mut current_chunk_lines, 200);
                chunk_start_line = (line_idx + 1).saturating_sub(current_chunk_lines.len()) + 1;
                chunk_start_page = current_page;
                chunk_start_heading = format_heading_label(&current_h1, &current_sub);
            } else if current_chunk_lines.is_empty() {
                chunk_start_line = line_idx + 2;
                chunk_start_page = current_page;
                chunk_start_heading = format_heading_label(&current_h1, &current_sub);
            } else if !current_chunk_lines
                .last()
                .map(|l| l.trim().is_empty())
                .unwrap_or(false)
            {
                current_chunk_lines.push(String::new());
            }
        } else {
            if current_chunk_lines.is_empty() {
                chunk_start_line = line_idx + 1;
                chunk_start_page = current_page;
                chunk_start_heading = format_heading_label(&current_h1, &current_sub);
            }
            current_chunk_chars += line.chars().count() + 1;
            current_chunk_lines.push((*line).to_string());
            if current_chunk_chars >= 1100 {
                let chunk_text = current_chunk_lines.join("\n");
                score_and_push(
                    &chunk_text,
                    chunk_start_line,
                    chunk_start_page,
                    chunk_start_heading.as_deref(),
                );
                current_chunk_chars = retain_tail_overlap(&mut current_chunk_lines, 200);
                chunk_start_line = (line_idx + 1).saturating_sub(current_chunk_lines.len()) + 1;
                chunk_start_page = current_page;
                chunk_start_heading = format_heading_label(&current_h1, &current_sub);
            }
        }
    }

    if !current_chunk_lines.is_empty() {
        let chunk_text = current_chunk_lines.join("\n");
        score_and_push(
            &chunk_text,
            chunk_start_line,
            chunk_start_page,
            chunk_start_heading.as_deref(),
        );
    }
}

fn retain_tail_overlap(lines: &mut Vec<String>, target_chars: usize) -> usize {
    if target_chars == 0 || lines.len() <= 1 {
        lines.clear();
        return 0;
    }
    let mut keep_count = 0usize;
    let mut acc_chars = 0usize;
    for line in lines.iter().skip(1).rev() {
        let len = line.chars().count() + 1;
        if keep_count > 0 && acc_chars + len > target_chars {
            break;
        }
        acc_chars += len;
        keep_count += 1;
        if acc_chars >= target_chars {
            break;
        }
    }
    let split_idx = lines.len().saturating_sub(keep_count);
    *lines = lines.split_off(split_idx);
    lines.iter().map(|l| l.chars().count() + 1).sum()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_fold_diacritics_normalizes_french_characters() {
        assert_eq!(
            fold_diacritics("Archétypes & Spécialiste — Cœur d'Été"),
            "archetypes & specialiste — coeur d'ete"
        );
    }

    #[test]
    fn test_is_house_rule_snippet_detects_tags_and_folders() {
        assert!(is_house_rule_snippet(
            "01_wiki/regles/edge_maison.md",
            "Contenu standard"
        ));
        assert!(is_house_rule_snippet(
            "01_wiki/notes/combat.md",
            "Modification #regle-maison sur l'initiative"
        ));
        assert!(!is_house_rule_snippet(
            "01_wiki/lieux/seattle.md",
            "Description du quartier de Redmond"
        ));
    }

    #[test]
    fn test_retain_tail_overlap_preserves_trailing_context() {
        let mut lines = vec![
            "Ligne 1 tres ancienne du chunk.".to_string(),
            "Ligne 2 intermediaire avec un peu de contexte.".to_string(),
            "Ligne 3 fin du paragraphe precedent.".to_string(),
            "Ligne 4 debut de la transition.".to_string(),
        ];
        let retained_chars = retain_tail_overlap(&mut lines, 80);
        assert!(retained_chars > 0);
        assert!(lines.len() >= 2 && lines.len() <= 3);
        assert_eq!(lines.last().unwrap(), "Ligne 4 debut de la transition.");
    }
}
