pub mod chunker;
pub mod excel;
pub mod formula_transpiler;
pub mod hasher;
pub mod manifest_sync;
pub mod media;
pub mod parser;
pub mod pdf;
pub mod reconciliation;
pub mod table_proxy;

pub use chunker::{DocumentChunk, HierarchicalChunker, ParentSection};
pub use excel::{ExcelIngestError, ExcelIngestionReport, ExcelTableIngester};
pub use formula_transpiler::FormulaTranspiler;
pub use hasher::{HasherError, SourceHasher};
pub use manifest_sync::{ManifestSyncError, ManifestSyncManager, SyncDecision};
pub use media::{
    AudioTrackEntry, ImageAssetManifest, MediaIngestError, MultimodalIngester, SoundboardCatalog,
};
pub use parser::{ExtractedTable, MarkdownDocParser, SectionNode, TableType};
pub use pdf::{strip_repeated_pdf_watermarks, PdfDocParser};
pub use reconciliation::{
    ChangeType, FieldDiff, ReconciliationDiffEngine, RowDiff, TableDiffReport,
};
pub use table_proxy::{TableColumnSummary, TableProxyCard, TableProxyGenerator};

/// Extracts readable UTF-8 text from either a PDF document or a plain-text/Markdown file.
pub fn extract_document_text(path: &std::path::Path) -> anyhow::Result<String> {
    let ext = path
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_lowercase();
    if ext == "pdf" {
        PdfDocParser::extract_text(path)
    } else {
        Ok(std::fs::read_to_string(path)?)
    }
}
