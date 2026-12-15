use std::path::{Path, PathBuf};
use std::process::Command;
use anyhow::{Context, Result};

pub struct PdfDocParser;

fn locate_ocr_script() -> Option<PathBuf> {
    let direct = PathBuf::from("scripts/pdf_extract_ocr.py");
    if direct.exists() {
        return Some(direct);
    }
    let manifest_rel = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../scripts/pdf_extract_ocr.py");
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
        Some(theater_root.join("04_index").join("ocr_cache").join(cache_name))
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
    /// Extracts raw plain text from a PDF file using `pdf-extract`, falling back to PyMuPDF (`fitz`) and RapidOCR when native extraction fails or returns empty text (with persistent disk cache).
    pub fn extract_text<P: AsRef<Path>>(path: P) -> Result<String> {
        let p = path.as_ref();
        let cache_file = ocr_cache_path(p);
        if let Some(cf) = &cache_file {
            if let Ok(cached) = std::fs::read_to_string(cf) {
                if !cached.trim().is_empty() {
                    return Ok(cached);
                }
            }
        }

        let primary = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            pdf_extract::extract_text(p)
        }));

        if let Ok(Ok(text)) = &primary {
            if text.trim().len() >= 100 {
                write_text_cache(cache_file.as_ref(), text);
                return Ok(text.clone());
            }
        }

        if let Ok(fallback_text) = run_python_pdf_ocr_fallback(p) {
            if !fallback_text.trim().is_empty() {
                write_text_cache(cache_file.as_ref(), &fallback_text);
                if let Some(cf) = &cache_file {
                    let marker = cf.with_extension("ocr");
                    let _ = std::fs::write(marker, b"ocr");
                }
                return Ok(fallback_text);
            }
        }

        match primary {
            Ok(Ok(text)) => Ok(text),
            Ok(Err(e)) => Err(e).with_context(|| format!("Failed to extract text from PDF: {}", p.display())),
            Err(_) => anyhow::bail!("pdf_extract panicked and fallback failed for PDF: {}", p.display()),
        }
    }

    /// Extracts raw text from an in-memory byte buffer of a PDF, falling back to PyMuPDF + RapidOCR when needed.
    pub fn extract_text_from_bytes(bytes: &[u8]) -> Result<String> {
        let primary = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            pdf_extract::extract_text_from_mem(bytes)
        }));

        if let Ok(Ok(text)) = &primary {
            if text.trim().len() >= 100 {
                return Ok(text.clone());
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
                    return Ok(fallback_text);
                }
            }
        }

        match primary {
            Ok(Ok(text)) => Ok(text),
            Ok(Err(e)) => Err(e).context("Failed to extract text from in-memory PDF bytes"),
            Err(_) => anyhow::bail!("pdf_extract_from_mem panicked and fallback failed"),
        }
    }
}

