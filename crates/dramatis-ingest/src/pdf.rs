use anyhow::{Context, Result};
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::process::Command;

pub struct PdfDocParser;

fn is_explicit_watermark_line(trimmed: &str) -> bool {
    if trimmed.is_empty() || trimmed.starts_with("[[PAGE ") {
        return false;
    }
    let lower = trimmed.to_lowercase();
    let has_at_email = lower.contains('@') && lower.contains('.');
    let digit_count = lower.chars().filter(|c| c.is_ascii_digit()).count();
    let has_buyer_marker = lower.contains("exemplaire")
        || lower.contains("télécharg")
        || lower.contains("telecharg")
        || lower.contains("licensed to")
        || lower.contains("drivethru")
        || lower.contains("order #")
        || lower.contains("commande");

    if has_at_email
        && (has_buyer_marker
            || lower.contains(" - ")
            || lower.contains("black book")
            || digit_count >= 5)
    {
        return true;
    }
    has_buyer_marker && (digit_count >= 5 || lower.contains(" - "))
}

/// Strips buyer watermarks (email/order stamps) and repeated page footers
/// appearing on >= 60% of pages while preserving `[[PAGE N]]` markers and
/// running section headers containing `//`.
pub fn strip_repeated_pdf_watermarks(text: &str) -> String {
    let lines: Vec<&str> = text.lines().collect();
    let mut page_count: usize = 0;
    let mut page_line_freq: HashMap<String, usize> = HashMap::new();
    let mut seen_on_page: HashSet<String> = HashSet::new();

    for line in &lines {
        let trimmed = line.trim();
        if trimmed.starts_with("[[PAGE ") && trimmed.ends_with("]]") {
            page_count += 1;
            seen_on_page.clear();
            continue;
        }
        if page_count > 0
            && trimmed.len() >= 8
            && !trimmed.contains("//")
            && seen_on_page.insert(trimmed.to_string())
        {
            *page_line_freq.entry(trimmed.to_string()).or_insert(0) += 1;
        }
    }

    let check_repeated = page_count >= 4;
    let mut out: Vec<&str> = Vec::with_capacity(lines.len());
    for line in lines {
        let trimmed = line.trim();
        if is_explicit_watermark_line(trimmed) {
            continue;
        }
        if check_repeated && trimmed.len() >= 8 && !trimmed.contains("//") {
            if let Some(&freq) = page_line_freq.get(trimmed) {
                if freq * 100 >= page_count * 60 {
                    continue;
                }
            }
        }
        out.push(line);
    }

    out.join("\n")
}

fn locate_ocr_script() -> Option<PathBuf> {
    let direct = PathBuf::from("scripts/pdf_extract_ocr.py");
    if direct.exists() {
        return Some(direct);
    }
    let manifest_rel =
        PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../scripts/pdf_extract_ocr.py");
    if manifest_rel.exists() {
        return Some(manifest_rel);
    }
    if let Ok(exe) = std::env::current_exe() {
        for ancestor in exe.ancestors().take(5) {
            let candidate = ancestor.join("scripts/pdf_extract_ocr.py");
            if candidate.exists() {
                return Some(candidate);
            }
        }
    }
    None
}

fn run_python_pdf_ocr_fallback(path: &Path) -> Result<String> {
    let script = locate_ocr_script()
        .context("Script scripts/pdf_extract_ocr.py introuvable pour le repli PyMuPDF/OCR")?;

    let status_file_opt = path.parent().and_then(|parent| {
        if parent.file_name().and_then(|s| s.to_str()) == Some("00_sources") {
            parent
                .parent()
                .map(|root| root.join("04_index").join("import_status.json"))
        } else {
            None
        }
    });

    let mut last_err = String::new();
    for py_cmd in ["python", "py"] {
        let mut cmd = Command::new(py_cmd);
        cmd.arg(&script).arg(path);
        if let Some(sf) = &status_file_opt {
            cmd.env("DRAMATIS_IMPORT_STATUS_FILE", sf);
        }
        match cmd.output() {
            Ok(output) if output.status.success() => {
                let txt = String::from_utf8_lossy(&output.stdout).into_owned();
                if !txt.trim().is_empty() {
                    return Ok(txt);
                }
                last_err = String::from_utf8_lossy(&output.stderr).trim().to_string();
            }
            Ok(output) => {
                last_err = format!(
                    "{} exited {}: {}",
                    py_cmd,
                    output.status,
                    String::from_utf8_lossy(&output.stderr).trim()
                );
            }
            Err(e) => {
                last_err = format!("{} launch failed: {}", py_cmd, e);
            }
        }
    }

    anyhow::bail!("PyMuPDF/OCR fallback produced no text ({})", last_err)
}

fn ocr_cache_path(pdf_path: &Path) -> Option<PathBuf> {
    let meta = std::fs::metadata(pdf_path).ok()?;
    let file_name = pdf_path.file_name()?.to_string_lossy();
    let cache_name = format!("{}.{}.txt", file_name, meta.len());
    let parent = pdf_path.parent()?;
    if parent.file_name().and_then(|s| s.to_str()) == Some("00_sources") {
        let theater_root = parent.parent()?;
        Some(
            theater_root
                .join("04_index")
                .join("ocr_cache")
                .join(cache_name),
        )
    } else {
        Some(parent.join(".ocr_cache").join(cache_name))
    }
}

fn write_text_cache(cache_file: Option<&PathBuf>, text: &str) {
    if let Some(cf) = cache_file {
        if let Some(dir) = cf.parent() {
            let _ = std::fs::create_dir_all(dir);
        }
        let _ = std::fs::write(cf, text);
    }
}

impl PdfDocParser {
    /// Extracts raw plain text from a PDF file using PyMuPDF (`fitz`) with `[[PAGE N]]` markers (falling back to WinRT/RapidOCR if scanned, or `pdf-extract` if Python is unavailable), with persistent disk cache.
    pub fn extract_text<P: AsRef<Path>>(path: P) -> Result<String> {
        let p = path.as_ref();
        let cache_file = ocr_cache_path(p);
        if let Some(cf) = &cache_file {
            if let Ok(cached) = std::fs::read_to_string(cf) {
                if !cached.trim().is_empty() {
                    return Ok(strip_repeated_pdf_watermarks(&cached));
                }
            }
        }

        if let Ok(py_text) = run_python_pdf_ocr_fallback(p) {
            if !py_text.trim().is_empty() {
                let cleaned = strip_repeated_pdf_watermarks(&py_text);
                write_text_cache(cache_file.as_ref(), &cleaned);
                return Ok(cleaned);
            }
        }

        let primary = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            pdf_extract::extract_text(p)
        }));

        if let Ok(Ok(text)) = &primary {
            if text.trim().len() >= 100 {
                let cleaned = strip_repeated_pdf_watermarks(text);
                write_text_cache(cache_file.as_ref(), &cleaned);
                return Ok(cleaned);
            }
        }

        match primary {
            Ok(Ok(text)) => Ok(strip_repeated_pdf_watermarks(&text)),
            Ok(Err(e)) => {
                Err(e).with_context(|| format!("Failed to extract text from PDF: {}", p.display()))
            }
            Err(_) => anyhow::bail!("PyMuPDF and pdf_extract failed for PDF: {}", p.display()),
        }
    }

    /// Extracts raw text from an in-memory byte buffer of a PDF, falling back to PyMuPDF + RapidOCR when needed.
    pub fn extract_text_from_bytes(bytes: &[u8]) -> Result<String> {
        let primary = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            pdf_extract::extract_text_from_mem(bytes)
        }));

        if let Ok(Ok(text)) = &primary {
            if text.trim().len() >= 100 {
                return Ok(strip_repeated_pdf_watermarks(text));
            }
        }

        let tmp_path = std::env::temp_dir().join(format!(
            "dramatis_ocr_{}_{}.pdf",
            std::process::id(),
            bytes.len()
        ));
        if std::fs::write(&tmp_path, bytes).is_ok() {
            let res = run_python_pdf_ocr_fallback(&tmp_path);
            let _ = std::fs::remove_file(&tmp_path);
            if let Ok(fallback_text) = res {
                if !fallback_text.trim().is_empty() {
                    return Ok(strip_repeated_pdf_watermarks(&fallback_text));
                }
            }
        }

        match primary {
            Ok(Ok(text)) => Ok(strip_repeated_pdf_watermarks(&text)),
            Ok(Err(e)) => Err(e).context("Failed to extract text from in-memory PDF bytes"),
            Err(_) => anyhow::bail!("pdf_extract_from_mem panicked and fallback failed"),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_strip_repeated_pdf_watermarks_removes_buyer_and_repeated_footer() {
        let sample = "\
[[PAGE 1]]
SHADOWRUN: SIXIÈME ÉDITION
Adepte p. 85
Jean Dupont - jean.dupont@example.com - 202102/312305/787079
[[PAGE 2]]
SHADOWRUN: SIXIÈME ÉDITION
Decker p. 87
Jean Dupont - jean.dupont@example.com - 202102/312305/787079
[[PAGE 3]]
SHADOWRUN: SIXIÈME ÉDITION
Face p. 88
Jean Dupont - jean.dupont@example.com - 202102/312305/787079
[[PAGE 4]]
SHADOWRUN: SIXIÈME ÉDITION
Technomancien p. 94
Exemplaire de Jean Dupont (Commande #123456)
";
        let cleaned = strip_repeated_pdf_watermarks(sample);
        assert!(!cleaned.contains("jean.dupont@example.com"));
        assert!(!cleaned.contains("Exemplaire de Jean Dupont"));
        assert!(!cleaned.contains("SHADOWRUN: SIXIÈME ÉDITION"));
        assert!(cleaned.contains("[[PAGE 1]]"));
        assert!(cleaned.contains("Technomancien p. 94"));
    }

    #[test]
    fn test_strip_repeated_pdf_watermarks_preserves_running_section_headers() {
        let sample = "\
[[PAGE 1]]
ARCHÉTYPES  //  TECHNOMANCIEN
Corps de page 1
[[PAGE 2]]
ARCHÉTYPES  //  TECHNOMANCIEN
Corps de page 2
[[PAGE 3]]
ARCHÉTYPES  //  TECHNOMANCIEN
Corps de page 3
[[PAGE 4]]
ARCHÉTYPES  //  TECHNOMANCIEN
Corps de page 4
";
        let cleaned = strip_repeated_pdf_watermarks(sample);
        assert!(cleaned.contains("ARCHÉTYPES  //  TECHNOMANCIEN"));
        assert!(cleaned.contains("Corps de page 4"));
    }
}
