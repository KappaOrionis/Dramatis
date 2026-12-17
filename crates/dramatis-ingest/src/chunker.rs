use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DocumentChunk {
    pub chunk_id: String,
    pub parent_id: String,
    pub source_path: String,
    pub title: String,
    pub content: String,
    pub token_estimate: usize,
    pub breadcrumb: Vec<String>,
    #[serde(default)]
    pub page_number: Option<u32>,
    #[serde(default)]
    pub document_type: Option<String>,
    #[serde(default)]
    pub content_kind: Option<String>,
    #[serde(default)]
    pub is_house_rule: bool,
    #[serde(default)]
    pub gm_only: bool,
    #[serde(default)]
    pub prev_chunk_id: Option<String>,
    #[serde(default)]
    pub next_chunk_id: Option<String>,
}

impl DocumentChunk {
    /// Formats the chunk with a contextual metadata header for embedding & lexical retrieval
    /// (`Contextual Retrieval`).
    pub fn contextualized_text(&self) -> String {
        let file_name = std::path::Path::new(&self.source_path)
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or(&self.source_path);
        let mut parts = Vec::new();
        if !file_name.trim().is_empty() {
            parts.push(file_name.trim().to_string());
        }
        if let Some(dt) = self
            .document_type
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            parts.push(dt.to_string());
        }
        if let Some(pg) = self.page_number {
            parts.push(format!("p. {}", pg));
        }
        if !self.breadcrumb.is_empty() {
            parts.push(self.breadcrumb.join(" > "));
        } else if !self.title.trim().is_empty() {
            parts.push(self.title.trim().to_string());
        }
        if parts.is_empty() {
            self.content.clone()
        } else {
            format!("[Source: {}]\n{}", parts.join(" | "), self.content)
        }
    }
}

/// Classifies a chunk's structural role (`statblock`, `spell`, `table`, `toc_index`, `prose`)
/// so retrieval filters can distinguish RPG statblocks from TOC/index noise without fragile heuristics.
pub fn classify_content_kind(text: &str) -> &'static str {
    let lower = text.to_lowercase();
    let trimmed = text.trim();
    if trimmed.is_empty() {
        return "prose";
    }

    if lower.contains("durée d'incantation")
        || lower.contains("duree d'incantation")
        || lower.contains("temps d'incantation")
        || lower.contains("casting time")
        || ((lower.contains("portée") || lower.contains("portee")) && lower.contains("composantes"))
    {
        return "spell";
    }

    if lower.contains("métatype")
        || lower.contains("metatype")
        || lower.contains("moniteur d'états")
        || lower.contains("moniteur d'etats")
        || lower.contains("classe d'armure")
        || lower.contains("armor class")
        || lower.contains("compétences actives")
        || lower.contains("competences actives")
        || lower.contains("initiative/actions")
        || (lower.contains("characteristics") && lower.contains("abilities"))
    {
        return "statblock";
    }

    let pipe_lines = trimmed
        .lines()
        .filter(|l| l.trim_start().starts_with('|'))
        .count();
    if pipe_lines >= 3 {
        return "table";
    }

    let non_empty = trimmed
        .lines()
        .filter(|l| !l.trim().is_empty())
        .count()
        .max(1);
    let short_upper_lines = trimmed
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
    if short_upper_lines >= 5 && short_upper_lines * 10 >= non_empty * 7 {
        return "toc_index";
    }

    "prose"
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ParentSection {
    pub section_id: String,
    pub source_path: String,
    pub title: String,
    pub full_content: String,
    pub child_chunks: Vec<DocumentChunk>,
}

pub struct HierarchicalChunker {
    pub max_child_chars: usize,
    pub overlap_chars: usize,
}

impl Default for HierarchicalChunker {
    fn default() -> Self {
        Self {
            max_child_chars: 1200, // ~300-400 tokens
            overlap_chars: 200,
        }
    }
}

impl HierarchicalChunker {
    pub fn new(max_child_chars: usize) -> Self {
        Self {
            max_child_chars: max_child_chars.max(100),
            overlap_chars: (max_child_chars / 6).min(200),
        }
    }

    pub fn with_overlap(max_child_chars: usize, overlap_chars: usize) -> Self {
        let cap = max_child_chars.max(100);
        Self {
            max_child_chars: cap,
            overlap_chars: overlap_chars.min(cap / 2),
        }
    }

    pub fn split_section(
        &self,
        section_id: &str,
        source_path: &str,
        title: &str,
        content: &str,
        breadcrumb: &[String],
    ) -> ParentSection {
        self.split_section_with_metadata(
            section_id,
            source_path,
            title,
            content,
            breadcrumb,
            None,
            None,
            false,
            false,
        )
    }

    #[allow(clippy::too_many_arguments)]
    pub fn split_section_with_metadata(
        &self,
        section_id: &str,
        source_path: &str,
        title: &str,
        content: &str,
        breadcrumb: &[String],
        page_number: Option<u32>,
        document_type: Option<&str>,
        is_house_rule: bool,
        gm_only: bool,
    ) -> ParentSection {
        let units = self.break_into_units(content);
        let mut raw_chunks: Vec<(String, usize)> = Vec::new();
        let mut current_units: Vec<String> = Vec::new();
        let mut current_chars = 0usize;

        for unit in units {
            let unit_chars = unit.chars().count();
            let sep_chars = if current_units.is_empty() { 0 } else { 2 };
            if current_chars + sep_chars + unit_chars > self.max_child_chars
                && !current_units.is_empty()
            {
                let text = current_units.join("\n\n");
                let token_est = (text.chars().count() / 4).max(1);
                raw_chunks.push((text, token_est));
                current_units = Self::tail_overlap_units(&current_units, self.overlap_chars);
                current_chars = Self::joined_char_len(&current_units, 2);
            }
            if !current_units.is_empty() {
                current_chars += 2;
            }
            current_chars += unit_chars;
            current_units.push(unit);
        }

        if !current_units.is_empty() {
            let text = current_units.join("\n\n");
            let token_est = (text.chars().count() / 4).max(1);
            raw_chunks.push((text, token_est));
        }

        let total = raw_chunks.len();
        let doc_type_owned = document_type.map(str::to_string);
        let chunks = raw_chunks
            .into_iter()
            .enumerate()
            .map(|(idx, (text, token_estimate))| {
                let chunk_num = idx + 1;
                let chunk_id = format!("{}_chunk_{}", section_id, chunk_num);
                let prev_chunk_id = if idx > 0 {
                    Some(format!("{}_chunk_{}", section_id, idx))
                } else {
                    None
                };
                let next_chunk_id = if idx + 1 < total {
                    Some(format!("{}_chunk_{}", section_id, chunk_num + 1))
                } else {
                    None
                };
                let content_kind = Some(classify_content_kind(&text).to_string());
                DocumentChunk {
                    chunk_id,
                    parent_id: section_id.to_string(),
                    source_path: source_path.to_string(),
                    title: title.to_string(),
                    content: text,
                    token_estimate,
                    breadcrumb: breadcrumb.to_vec(),
                    page_number,
                    document_type: doc_type_owned.clone(),
                    content_kind,
                    is_house_rule,
                    gm_only,
                    prev_chunk_id,
                    next_chunk_id,
                }
            })
            .collect();

        ParentSection {
            section_id: section_id.to_string(),
            source_path: source_path.to_string(),
            title: title.to_string(),
            full_content: content.to_string(),
            child_chunks: chunks,
        }
    }

    /// Breaks text into paragraph units, further splitting oversized PDF blocks that lack `\n\n`
    /// along line (or character) boundaries so no chunk exceeds `max_child_chars`.
    fn break_into_units(&self, content: &str) -> Vec<String> {
        let mut units = Vec::new();
        for raw_para in content.split("\n\n") {
            let trimmed = raw_para.trim();
            if trimmed.is_empty() {
                continue;
            }
            if trimmed.chars().count() <= self.max_child_chars {
                units.push(trimmed.to_string());
                continue;
            }
            let mut line_buf: Vec<String> = Vec::new();
            let mut line_chars = 0usize;
            for line in trimmed.lines() {
                let l_trim = line.trim_end();
                let l_len = l_trim.chars().count();
                if l_len > self.max_child_chars {
                    if !line_buf.is_empty() {
                        units.push(line_buf.join("\n"));
                        line_buf.clear();
                        line_chars = 0;
                    }
                    let chars: Vec<char> = l_trim.chars().collect();
                    let step = self
                        .max_child_chars
                        .saturating_sub(self.overlap_chars)
                        .max(1);
                    let mut start = 0;
                    while start < chars.len() {
                        let end = (start + self.max_child_chars).min(chars.len());
                        units.push(chars[start..end].iter().collect());
                        if end >= chars.len() {
                            break;
                        }
                        start += step;
                    }
                    continue;
                }
                let sep = if line_buf.is_empty() { 0 } else { 1 };
                if line_chars + sep + l_len > self.max_child_chars && !line_buf.is_empty() {
                    units.push(line_buf.join("\n"));
                    line_buf = Self::tail_overlap_units(&line_buf, self.overlap_chars);
                    line_chars = Self::joined_char_len(&line_buf, 1);
                }
                if !line_buf.is_empty() {
                    line_chars += 1;
                }
                line_chars += l_len;
                line_buf.push(l_trim.to_string());
            }
            if !line_buf.is_empty() {
                units.push(line_buf.join("\n"));
            }
        }
        units
    }

    fn tail_overlap_units(units: &[String], target_chars: usize) -> Vec<String> {
        if target_chars == 0 || units.is_empty() {
            return Vec::new();
        }
        let mut kept = Vec::new();
        let mut acc = 0usize;
        for u in units.iter().rev() {
            let len = u.chars().count();
            if !kept.is_empty() && acc + len > target_chars {
                break;
            }
            if len > target_chars && kept.is_empty() {
                // Keep only the trailing window of an oversized unit aligned on a word boundary.
                let skip_chars = len.saturating_sub(target_chars);
                let raw_tail: String = u.chars().skip(skip_chars).collect();
                let clean_tail = if skip_chars > 0 {
                    raw_tail
                        .find(char::is_whitespace)
                        .map(|ws| raw_tail[ws..].trim_start().to_string())
                        .filter(|s| !s.is_empty())
                        .unwrap_or(raw_tail)
                } else {
                    raw_tail
                };
                kept.push(clean_tail);
                break;
            }
            acc += len;
            kept.push(u.clone());
            if acc >= target_chars {
                break;
            }
        }
        kept.reverse();
        kept
    }

    fn joined_char_len(items: &[String], sep_len: usize) -> usize {
        if items.is_empty() {
            return 0;
        }
        items.iter().map(|s| s.chars().count()).sum::<usize>() + sep_len * (items.len() - 1)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_chunker_overlap_and_prev_next_links() {
        let chunker = HierarchicalChunker::with_overlap(160, 40);
        let text = [
            "Premier paragraphe sur l'Adepte et son code d'honneur strict dans les Ombres.",
            "Deuxieme paragraphe sur les pouvoirs physiques et les reflexe ameliores.",
            "Troisieme paragraphe sur l'equipement, la veste pare-balles et les contacts.",
            "Quatrieme paragraphe sur les nuyens de depart et les priorites de creation.",
        ]
        .join("\n\n");

        let sec = chunker.split_section_with_metadata(
            "sec_adepte",
            "00_sources/sr6_01_shadowrun_6_web_v1.pdf",
            "Adepte",
            &text,
            &["Chapitre 2".to_string(), "Archétypes".to_string()],
            Some(85),
            Some("Livre de règles"),
            false,
            false,
        );

        assert!(sec.child_chunks.len() >= 2);
        let first = &sec.child_chunks[0];
        let second = &sec.child_chunks[1];
        assert!(first.prev_chunk_id.is_none());
        assert_eq!(
            first.next_chunk_id.as_deref(),
            Some(second.chunk_id.as_str())
        );
        assert_eq!(
            second.prev_chunk_id.as_deref(),
            Some(first.chunk_id.as_str())
        );
        assert_eq!(first.page_number, Some(85));
        assert_eq!(first.document_type.as_deref(), Some("Livre de règles"));
        // Verify word-boundary tail overlap carried from first chunk into second chunk
        assert!(
            second.content.contains("reflexe ameliores.") && !second.content.starts_with("oirs"),
            "Expected word-aligned overlapping tail in second chunk: {}",
            second.content
        );
    }

    #[test]
    fn test_chunker_splits_pdf_blocks_without_double_newlines() {
        let chunker = HierarchicalChunker::with_overlap(180, 45);
        let lines: Vec<String> = (1..=12)
            .map(|i| format!("Ligne {} du bloc PDF continu sans double saut.", i))
            .collect();
        let pdf_block = lines.join("\n");

        let sec = chunker.split_section(
            "pdf_p94",
            "00_sources/sr6.pdf",
            "Technomancien",
            &pdf_block,
            &[],
        );
        assert!(sec.child_chunks.len() >= 3);
        for c in &sec.child_chunks {
            assert!(c.content.chars().count() <= 240);
        }
        let ctx = sec.child_chunks[0].contextualized_text();
        assert!(ctx.starts_with("[Source: sr6.pdf | Technomancien]"));
    }

    #[test]
    fn test_classify_content_kind_and_contextualized_text() {
        let statblock = "MÉTATYPE : NAIN\nCON 4 AGI 2\nCompétences actives : Piratage 6\nMoniteur d'états : 10/12";
        assert_eq!(classify_content_kind(statblock), "statblock");

        let spell =
            "Boule de feu\nDurée d'incantation : 1 action\nPortée : 45 m\nComposantes : V, G, M";
        assert_eq!(classify_content_kind(spell), "spell");

        let toc = "CON\nAGI\nREA\nFOR\nVOL\nLOG\nINT";
        assert_eq!(classify_content_kind(toc), "toc_index");

        let chunk = DocumentChunk {
            chunk_id: "c1".to_string(),
            parent_id: "p1".to_string(),
            source_path: "00_sources/sr6_01.pdf".to_string(),
            title: "Technomancien".to_string(),
            content: "Texte du technomancien.".to_string(),
            token_estimate: 6,
            breadcrumb: vec!["Archétypes".to_string(), "Technomancien".to_string()],
            page_number: Some(94),
            document_type: Some("Livre de règles".to_string()),
            content_kind: Some("statblock".to_string()),
            is_house_rule: false,
            gm_only: false,
            prev_chunk_id: None,
            next_chunk_id: None,
        };
        assert_eq!(
            chunk.contextualized_text(),
            "[Source: sr6_01.pdf | Livre de règles | p. 94 | Archétypes > Technomancien]\nTexte du technomancien."
        );
    }
}
