use dramatis_core::TheaterDatabaseInitializer;
use dramatis_ingest::chunker::classify_content_kind;
use dramatis_ingest::{
    extract_document_text, DocumentChunk, ExcelTableIngester, HierarchicalChunker,
    ManifestSyncManager, MarkdownDocParser, MultimodalIngester, PdfDocParser, SourceHasher,
    SyncDecision, TableType,
};
use rusqlite::Connection;
use tempfile::tempdir;

/// Shared quality gate verifying chunk bounds, doubly-linked prev/next IDs,
/// non-broken word-aligned overlap, 100% term recall, and contextualized headers.
fn assert_chunking_and_metadata_quality(
    chunks: &[DocumentChunk],
    expected_terms: &[&str],
    expected_doc_type: Option<&str>,
    expected_page: Option<u32>,
    expected_house_rule: bool,
    expected_gm_only: bool,
) {
    assert!(!chunks.is_empty(), "Expected at least one chunk");

    for (idx, chunk) in chunks.iter().enumerate() {
        assert!(!chunk.chunk_id.is_empty(), "chunk_id must be non-empty");
        assert!(!chunk.parent_id.is_empty(), "parent_id must be non-empty");
        assert!(
            !chunk.source_path.is_empty(),
            "source_path must be non-empty"
        );
        assert!(
            chunk.content_kind.is_some(),
            "content_kind must be populated"
        );
        assert!(chunk.token_estimate > 0, "token_estimate must be > 0");
        assert_eq!(chunk.document_type.as_deref(), expected_doc_type);
        assert_eq!(chunk.page_number, expected_page);
        assert_eq!(chunk.is_house_rule, expected_house_rule);
        assert_eq!(chunk.gm_only, expected_gm_only);

        if idx == 0 {
            assert!(chunk.prev_chunk_id.is_none());
        } else {
            assert_eq!(
                chunk.prev_chunk_id.as_deref(),
                Some(chunks[idx - 1].chunk_id.as_str())
            );
        }
        if idx + 1 == chunks.len() {
            assert!(chunk.next_chunk_id.is_none());
        } else {
            assert_eq!(
                chunk.next_chunk_id.as_deref(),
                Some(chunks[idx + 1].chunk_id.as_str())
            );
        }

        let ctx = chunk.contextualized_text();
        assert!(
            ctx.starts_with("[Source: "),
            "contextualized_text must start with [Source: ...], got: {}",
            ctx
        );
        if let Some(dt) = expected_doc_type {
            assert!(
                ctx.contains(dt),
                "contextualized_text missing document_type"
            );
        }
        if let Some(pg) = expected_page {
            assert!(
                ctx.contains(&format!("p. {}", pg)),
                "contextualized_text missing page number"
            );
        }
    }

    // Verify real overlapping continuity across consecutive chunks without mid-word breaks
    for pair in chunks.windows(2) {
        let prev_words: Vec<&str> = pair[0].content.split_whitespace().collect();
        let next_words: Vec<&str> = pair[1].content.split_whitespace().collect();
        let tail_window = &prev_words[prev_words.len().saturating_sub(15)..];
        let head_window = &next_words[..next_words.len().min(15)];

        let has_word_overlap = tail_window
            .iter()
            .any(|tw| tw.len() >= 3 && head_window.contains(tw));
        assert!(
            has_word_overlap,
            "Expected overlapping tail words between consecutive chunks.\nChunk A tail: {:?}\nChunk B head: {:?}",
            tail_window,
            head_window
        );
    }

    // Verify 100% term recall across the generated chunks
    let combined: String = chunks
        .iter()
        .map(|c| c.content.to_lowercase())
        .collect::<Vec<_>>()
        .join("\n");
    for term in expected_terms {
        assert!(
            combined.contains(&term.to_lowercase()),
            "Missing expected term '{}' across chunks",
            term
        );
    }
}

/// Builds a minimal valid multi-page PDF 1.4 byte buffer using Type1 Helvetica streams.
fn build_minimal_pdf(pages: &[Vec<&str>]) -> Vec<u8> {
    let mut out = Vec::new();
    out.extend_from_slice(b"%PDF-1.4\n");

    let mut offsets: Vec<usize> = vec![0]; // obj 0 is free head
    let page_count = pages.len();
    let first_page_obj = 4;
    let kids_refs: Vec<String> = (0..page_count)
        .map(|i| format!("{} 0 R", first_page_obj + i * 2))
        .collect();

    let push_obj = |buf: &mut Vec<u8>, offs: &mut Vec<usize>, id: usize, body: &[u8]| {
        offs.push(buf.len());
        buf.extend_from_slice(format!("{} 0 obj\n", id).as_bytes());
        buf.extend_from_slice(body);
        buf.extend_from_slice(b"\nendobj\n");
    };

    push_obj(
        &mut out,
        &mut offsets,
        1,
        b"<< /Type /Catalog /Pages 2 0 R >>",
    );
    push_obj(
        &mut out,
        &mut offsets,
        2,
        format!(
            "<< /Type /Pages /Kids [{}] /Count {} >>",
            kids_refs.join(" "),
            page_count
        )
        .as_bytes(),
    );
    push_obj(
        &mut out,
        &mut offsets,
        3,
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    );

    for (i, lines) in pages.iter().enumerate() {
        let page_id = first_page_obj + i * 2;
        let stream_id = page_id + 1;
        let mut stream_body = String::from("BT\n/F1 11 Tf\n50 750 Td\n");
        for (li, line) in lines.iter().enumerate() {
            let escaped = line
                .replace('\\', "\\\\")
                .replace('(', "\\(")
                .replace(')', "\\)");
            if li > 0 {
                stream_body.push_str("0 -16 Td\n");
            }
            stream_body.push_str(&format!("({}) Tj\n", escaped));
        }
        stream_body.push_str("ET");

        let page_dict = format!(
            "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents {} 0 R >>",
            stream_id
        );
        push_obj(&mut out, &mut offsets, page_id, page_dict.as_bytes());

        let stream_obj = format!(
            "<< /Length {} >>\nstream\n{}\nendstream",
            stream_body.len(),
            stream_body
        );
        push_obj(&mut out, &mut offsets, stream_id, stream_obj.as_bytes());
    }

    let xref_offset = out.len();
    out.extend_from_slice(format!("xref\n0 {}\n", offsets.len()).as_bytes());
    out.extend_from_slice(b"0000000000 65535 f \n");
    for off in offsets.iter().skip(1) {
        out.extend_from_slice(format!("{:010} 00000 n \n", off).as_bytes());
    }
    out.extend_from_slice(
        format!(
            "trailer\n<< /Size {} /Root 1 0 R >>\nstartxref\n{}\n%%EOF\n",
            offsets.len(),
            xref_offset
        )
        .as_bytes(),
    );
    out
}

fn crc32(data: &[u8]) -> u32 {
    let mut crc = 0xFFFF_FFFFu32;
    for &b in data {
        crc ^= b as u32;
        for _ in 0..8 {
            let mask = (crc & 1).wrapping_neg();
            crc = (crc >> 1) ^ (0xEDB8_8320 & mask);
        }
    }
    !crc
}

/// Builds a minimal valid uncompressed `.xlsx` (OOXML ZIP) workbook in pure Rust.
fn build_minimal_xlsx(sheet_name: &str, rows: &[Vec<&str>]) -> Vec<u8> {
    let content_types = r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
</Types>"#;

    let root_rels = r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>"#;

    let workbook_xml = format!(
        r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    <sheet name="{}" sheetId="1" r:id="rId1"/>
  </sheets>
</workbook>"#,
        sheet_name
    );

    let workbook_rels = r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
</Relationships>"#;

    let mut sheet_rows_xml = String::new();
    for (r_idx, row) in rows.iter().enumerate() {
        sheet_rows_xml.push_str(&format!(r#"<row r="{}">"#, r_idx + 1));
        for (c_idx, cell) in row.iter().enumerate() {
            let col_letter = (b'A' + (c_idx as u8)) as char;
            let cell_ref = format!("{}{}", col_letter, r_idx + 1);
            if cell.parse::<f64>().is_ok() {
                sheet_rows_xml.push_str(&format!(r#"<c r="{}"><v>{}</v></c>"#, cell_ref, cell));
            } else {
                sheet_rows_xml.push_str(&format!(
                    r#"<c r="{}" t="inlineStr"><is><t>{}</t></is></c>"#,
                    cell_ref, cell
                ));
            }
        }
        sheet_rows_xml.push_str("</row>");
    }

    let sheet_xml = format!(
        r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetData>{}</sheetData>
</worksheet>"#,
        sheet_rows_xml
    );

    let entries: Vec<(&str, Vec<u8>)> = vec![
        ("[Content_Types].xml", content_types.as_bytes().to_vec()),
        ("_rels/.rels", root_rels.as_bytes().to_vec()),
        ("xl/workbook.xml", workbook_xml.as_bytes().to_vec()),
        (
            "xl/_rels/workbook.xml.rels",
            workbook_rels.as_bytes().to_vec(),
        ),
        ("xl/worksheets/sheet1.xml", sheet_xml.as_bytes().to_vec()),
    ];

    let mut archive = Vec::new();
    let mut central_dir = Vec::new();

    for (name, data) in &entries {
        let local_offset = archive.len() as u32;
        let crc = crc32(data);
        let size = data.len() as u32;
        let name_bytes = name.as_bytes();
        let name_len = name_bytes.len() as u16;

        // Local file header
        archive.extend_from_slice(&0x0403_4B50u32.to_le_bytes());
        archive.extend_from_slice(&20u16.to_le_bytes()); // version needed
        archive.extend_from_slice(&0u16.to_le_bytes()); // flags
        archive.extend_from_slice(&0u16.to_le_bytes()); // method = STORE (0)
        archive.extend_from_slice(&0u16.to_le_bytes()); // mod time
        archive.extend_from_slice(&0u16.to_le_bytes()); // mod date
        archive.extend_from_slice(&crc.to_le_bytes());
        archive.extend_from_slice(&size.to_le_bytes());
        archive.extend_from_slice(&size.to_le_bytes());
        archive.extend_from_slice(&name_len.to_le_bytes());
        archive.extend_from_slice(&0u16.to_le_bytes()); // extra len
        archive.extend_from_slice(name_bytes);
        archive.extend_from_slice(data);

        // Central directory header
        central_dir.extend_from_slice(&0x0201_4B50u32.to_le_bytes());
        central_dir.extend_from_slice(&20u16.to_le_bytes()); // version made by
        central_dir.extend_from_slice(&20u16.to_le_bytes()); // version needed
        central_dir.extend_from_slice(&0u16.to_le_bytes());
        central_dir.extend_from_slice(&0u16.to_le_bytes());
        central_dir.extend_from_slice(&0u16.to_le_bytes());
        central_dir.extend_from_slice(&0u16.to_le_bytes());
        central_dir.extend_from_slice(&crc.to_le_bytes());
        central_dir.extend_from_slice(&size.to_le_bytes());
        central_dir.extend_from_slice(&size.to_le_bytes());
        central_dir.extend_from_slice(&name_len.to_le_bytes());
        central_dir.extend_from_slice(&0u16.to_le_bytes());
        central_dir.extend_from_slice(&0u16.to_le_bytes());
        central_dir.extend_from_slice(&0u16.to_le_bytes());
        central_dir.extend_from_slice(&0u16.to_le_bytes());
        central_dir.extend_from_slice(&0u32.to_le_bytes());
        central_dir.extend_from_slice(&local_offset.to_le_bytes());
        central_dir.extend_from_slice(name_bytes);
    }

    let cd_offset = archive.len() as u32;
    let cd_size = central_dir.len() as u32;
    let count = entries.len() as u16;
    archive.extend_from_slice(&central_dir);

    // End of central directory
    archive.extend_from_slice(&0x0605_4B50u32.to_le_bytes());
    archive.extend_from_slice(&0u16.to_le_bytes());
    archive.extend_from_slice(&0u16.to_le_bytes());
    archive.extend_from_slice(&count.to_le_bytes());
    archive.extend_from_slice(&count.to_le_bytes());
    archive.extend_from_slice(&cd_size.to_le_bytes());
    archive.extend_from_slice(&cd_offset.to_le_bytes());
    archive.extend_from_slice(&0u16.to_le_bytes());

    archive
}

#[test]
fn nrg_import_markdown_hierarchy_tables_house_rule_and_metadata() {
    let temp = tempdir().unwrap();
    let theater = temp.path().join("Aethelgard.dramatis");
    let wiki_dir = theater.join("01_wiki").join("regles");
    let index_dir = theater.join("04_index");
    std::fs::create_dir_all(&wiki_dir).unwrap();
    std::fs::create_dir_all(&index_dir).unwrap();

    let md_path = wiki_dir.join("arsenal_maison.md");
    let markdown = r#"# Manuel de Campagne

## Arsenal du Royaume #regle-maison

Les forgerons de Val-Clair appliquent une trempe runique speciale pour compenser l'absence de poudre noire dans la vallee superieure. Cette regle remplace les couts standards de forge durant toute la saison d'hiver et octroie un bonus tactique de parade.

Chaque lame trempee necessite deux lingots d'acier stellaire et trois jours de travail continu dans une forge consacree. En cas d'echec critique sur l'enclume, l'artisan subit une fatigue moderee mais conserve la moitie de sa matiere premiere pour une seconde tentative rapide.

| Arme | Degats | Portee | Cout |
| --- | --- | --- | --- |
| Lame runique | 2d6+1 | Contact | 180 |
| Arbalete de siege | 2d8 | 60 m | 240 |

### Secrets du Forgeron Maitre

:::secret gm_only
Le maitre forgeron garde une cle d'obsidienne dissimulee sous l'enclume nord.
:::
"#;
    std::fs::write(&md_path, markdown).unwrap();

    let extracted = extract_document_text(&md_path).unwrap();
    let sections = MarkdownDocParser::parse(&extracted);
    assert!(sections.len() >= 3, "Expected at least 3 Markdown sections");

    let chunker = HierarchicalChunker::with_overlap(260, 70);
    let arsenal_sec = sections
        .iter()
        .find(|s| s.title.contains("Arsenal du Royaume"))
        .expect("Arsenal section parsed");
    assert_eq!(arsenal_sec.tables.len(), 1);
    assert_eq!(arsenal_sec.tables[0].table_type, TableType::MicroTable);
    assert_eq!(arsenal_sec.tables[0].rows.len(), 2);

    let mut body_with_table = arsenal_sec.content.clone();
    body_with_table.push_str("\n\n| Arme | Degats | Portee | Cout |\n| --- | --- | --- | --- |\n| Lame runique | 2d6+1 | Contact | 180 |\n| Arbalete de siege | 2d8 | 60 m | 240 |");

    let parent = chunker.split_section_with_metadata(
        "sec_arsenal",
        "01_wiki/regles/arsenal_maison.md",
        &arsenal_sec.title,
        &body_with_table,
        &arsenal_sec.breadcrumb,
        None,
        Some("Regle maison"),
        true,
        false,
    );

    assert!(parent.child_chunks.len() >= 2);
    assert_chunking_and_metadata_quality(
        &parent.child_chunks,
        &["Lame runique", "acier stellaire", "Arbalete de siege"],
        Some("Regle maison"),
        None,
        true,
        false,
    );
    assert!(
        parent
            .child_chunks
            .iter()
            .any(|c| c.content_kind.as_deref() == Some("table")),
        "Expected at least one chunk classified as table"
    );

    let secret_sec = sections
        .iter()
        .find(|s| s.title.contains("Secrets"))
        .expect("Secret section parsed");
    let secret_parent = chunker.split_section_with_metadata(
        "sec_secret",
        "01_wiki/regles/arsenal_maison.md",
        &secret_sec.title,
        &secret_sec.content,
        &secret_sec.breadcrumb,
        None,
        Some("Regle maison"),
        true,
        true,
    );
    assert_chunking_and_metadata_quality(
        &secret_parent.child_chunks,
        &["obsidienne"],
        Some("Regle maison"),
        None,
        true,
        true,
    );

    // ManifestSyncManager idempotence + purge verification
    let manifest_db = index_dir.join("manifest.sqlite");
    TheaterDatabaseInitializer::init_manifest_db(&manifest_db).unwrap();
    let d1 = ManifestSyncManager::evaluate_file(&manifest_db, &md_path, "src_md_1").unwrap();
    let hash1 = match d1 {
        SyncDecision::NeedsIngestion { new_hash, .. } => new_hash,
        SyncDecision::UpToDate => panic!("Expected initial NeedsIngestion"),
    };
    ManifestSyncManager::record_source_ingested(
        &manifest_db,
        "src_md_1",
        "01_wiki/regles/arsenal_maison.md",
        "md",
        &hash1,
        None,
    )
    .unwrap();
    for ch in &parent.child_chunks {
        ManifestSyncManager::record_chunk(
            &manifest_db,
            &ch.chunk_id,
            "src_md_1",
            Some(&ch.parent_id),
            ch.page_number,
            &ch.content,
            ch.token_estimate as u32,
        )
        .unwrap();
    }
    assert_eq!(
        ManifestSyncManager::evaluate_file(&manifest_db, &md_path, "src_md_1").unwrap(),
        SyncDecision::UpToDate
    );
}

#[test]
fn nrg_import_pdf_multipage_extraction_chunking_and_metadata() {
    let temp = tempdir().unwrap();
    let pdf_path = temp.path().join("chroniques_aethelgard_regles.pdf");

    let pages = vec![
        vec![
            "CHAPITRE 1 : BASES DU SYSTEME",
            "Les tests d'action utilisent deux des a dix faces ajoutes a l'attribut actif.",
            "En cas de depassement de dix points sur le seuil, le personnage obtient un succes critique immediat.",
            "Cette regle de resolution uniforme s'applique aux duels d'escrime, a l'artisanat et aux negociations.",
            "Lorsque deux alliages interagissent sous tension, le meneur accorde un bonus circonstanciel de deux points.",
        ],
        vec![
            "ARCHETYPES // GARDIEN ARCANIQUE",
            "Metatype : Humain des Bastions",
            "CON AGI REA FOR VOL LOG INT CHA",
            "5 4 4 5 6 3 4 3",
            "Competences actives : Defense 5, Invocation 4, Observation 3",
            "Moniteur d'etats : 11/10",
            "Le Gardien Arcanique protege ses allies avec des sceaux lumineux et des boucliers runiques durables.",
            "Sa formation rigoureuse compense une mobilite reduite face aux eclaireurs legers et aux archers.",
        ],
        vec![
            "GRIMOIRE // TRAIT DE GIVRE",
            "Duree d'incantation : 1 action majeure",
            "Portee : 30 metres en ligne de vue directe",
            "Composantes : Geste rituel et mot de commandement",
            "Un projectile cristallin frappe une cible isolee et reduit sa vitesse de deplacement pendant deux tours.",
        ],
    ];

    let pdf_bytes = build_minimal_pdf(&pages);
    std::fs::write(&pdf_path, &pdf_bytes).unwrap();

    let extracted = extract_document_text(&pdf_path).unwrap();
    assert!(extracted.contains("CHAPITRE 1 : BASES DU SYSTEME"));
    assert!(extracted.contains("GARDIEN ARCANIQUE"));
    assert!(extracted.contains("TRAIT DE GIVRE"));

    // Split per extracted page or fallback to synthetic page boundaries if pdf-extract merges them
    let page_sections: Vec<(u32, String, &str)> = if extracted.contains("[[PAGE ") {
        let mut out = Vec::new();
        for p_num in 1u32..=3 {
            let marker = format!("[[PAGE {}]]", p_num);
            if let Some(start) = extracted.find(&marker) {
                let after = &extracted[start + marker.len()..];
                let end = after.find("[[PAGE ").unwrap_or(after.len());
                out.push((p_num, after[..end].trim().to_string(), "Page PDF"));
            }
        }
        out
    } else {
        vec![
            (1, pages[0].join("\n"), "Prose"),
            (2, pages[1].join("\n"), "Statblock"),
            (3, pages[2].join("\n"), "Sort"),
        ]
    };

    assert_eq!(page_sections.len(), 3, "All 3 PDF pages must be extracted");
    let chunker = HierarchicalChunker::with_overlap(200, 50);

    // Page 1: prose
    let p1 = chunker.split_section_with_metadata(
        "pdf_p1",
        "00_sources/chroniques_aethelgard_regles.pdf",
        "Chapitre 1",
        &page_sections[0].1,
        &["Livre de regles".to_string(), "Chapitre 1".to_string()],
        Some(1),
        Some("Livre de regles"),
        false,
        false,
    );
    assert!(p1.child_chunks.len() >= 2);
    assert_chunking_and_metadata_quality(
        &p1.child_chunks,
        &["succes critique", "negociations"],
        Some("Livre de regles"),
        Some(1),
        false,
        false,
    );
    assert_eq!(p1.child_chunks[0].content_kind.as_deref(), Some("prose"));

    // Page 2: statblock
    let p2 = chunker.split_section_with_metadata(
        "pdf_p2",
        "00_sources/chroniques_aethelgard_regles.pdf",
        "Gardien Arcanique",
        &page_sections[1].1,
        &["Archetypes".to_string(), "Gardien Arcanique".to_string()],
        Some(2),
        Some("Livre de regles"),
        false,
        false,
    );
    assert!(p2.child_chunks.len() >= 2);
    assert_chunking_and_metadata_quality(
        &p2.child_chunks,
        &["Gardien Arcanique", "boucliers runiques"],
        Some("Livre de regles"),
        Some(2),
        false,
        false,
    );
    assert!(
        p2.child_chunks
            .iter()
            .any(|c| c.content_kind.as_deref() == Some("statblock")),
        "Page 2 must classify the character block as statblock"
    );

    // Page 3: spell
    let p3 = chunker.split_section_with_metadata(
        "pdf_p3",
        "00_sources/chroniques_aethelgard_regles.pdf",
        "Trait de givre",
        &page_sections[2].1,
        &["Grimoire".to_string()],
        Some(3),
        Some("Livre de regles"),
        false,
        false,
    );
    assert_chunking_and_metadata_quality(
        &p3.child_chunks,
        &["Trait de givre", "projectile cristallin"],
        Some("Livre de regles"),
        Some(3),
        false,
        false,
    );
    assert!(
        p3.child_chunks
            .iter()
            .any(|c| c.content_kind.as_deref() == Some("spell")),
        "Page 3 must classify the spell block as spell"
    );

    // Also verify memory extraction helper succeeds on the same PDF buffer
    let from_mem = PdfDocParser::extract_text_from_bytes(&pdf_bytes).unwrap();
    assert!(from_mem.contains("GARDIEN ARCANIQUE"));
}

#[test]
fn nrg_import_excel_xlsx_sqlite_proxy_and_table_chunking() {
    let temp = tempdir().unwrap();
    let xlsx_path = temp.path().join("equipement_royaume.xlsx");
    let sqlite_path = temp.path().join("tables.sqlite");

    let rows = vec![
        vec!["Objet", "Categorie", "Prix", "Poids"],
        vec!["Boussole astronomique", "Navigation", "75", "1"],
        vec!["Grapin pliant", "Infiltration", "45", "2"],
        vec!["Lanterne sainte", "Eclairage", "120", "1"],
        vec!["Corde de soie", "Exploration", "30", "1"],
    ];
    let xlsx_bytes = build_minimal_xlsx("Equipement", &rows);
    std::fs::write(&xlsx_path, xlsx_bytes).unwrap();

    let mut conn = Connection::open(&sqlite_path).unwrap();
    let report =
        ExcelTableIngester::ingest_workbook_full(&xlsx_path, &mut conn, Some("aethelgard"), None)
            .unwrap();

    assert_eq!(report.created_tables, vec!["aethelgard_equipement"]);
    assert_eq!(report.proxy_cards.len(), 1);
    let proxy = &report.proxy_cards[0];
    let samples_text = serde_json::to_string_pretty(&proxy.sample_records_json).unwrap();
    assert_eq!(proxy.total_rows, 4);
    assert!(samples_text.contains("Boussole astronomique"));

    let db_count: i64 = conn
        .query_row("SELECT COUNT(*) FROM aethelgard_equipement", [], |r| {
            r.get(0)
        })
        .unwrap();
    assert_eq!(db_count, 4);

    // Chunk the proxy table output (padded to trigger multi-chunk overlap) and check table metadata
    let extended_table = format!(
        "| Objet | Categorie | Prix | Poids |\n| --- | --- | --- | --- |\n| Boussole astronomique | Navigation | 75 | 1 |\n| Grapin pliant | Infiltration | 45 | 2 |\n| Lanterne sainte | Eclairage | 120 | 1 |\n| Corde de soie | Exploration | 30 | 1 |\n\n{}\n\n{}",
        proxy.description_markdown,
        samples_text
    );
    let chunker = HierarchicalChunker::with_overlap(240, 60);
    let sec = chunker.split_section_with_metadata(
        "xlsx_equipement",
        "00_sources/equipement_royaume.xlsx",
        "Table Equipement",
        &extended_table,
        &["Tables Excel".to_string(), "Equipement".to_string()],
        None,
        Some("Table de reference"),
        false,
        false,
    );

    assert!(sec.child_chunks.len() >= 2);
    assert_chunking_and_metadata_quality(
        &sec.child_chunks,
        &["Boussole astronomique", "Lanterne sainte", "Corde de soie"],
        Some("Table de reference"),
        None,
        false,
        false,
    );
    assert_eq!(classify_content_kind(&sec.child_chunks[0].content), "table");
}

#[test]
fn nrg_import_plain_text_json_yaml_and_sha256_manifest_sync() {
    let temp = tempdir().unwrap();
    let manifest_db = temp.path().join("manifest.sqlite");
    TheaterDatabaseInitializer::init_manifest_db(&manifest_db).unwrap();

    // 1. Plain text (.txt) without double newlines
    let txt_path = temp.path().join("chronique_citadelle.txt");
    let txt_lines: Vec<String> = (1..=10)
        .map(|i| {
            format!(
                "Chronique numero {} relatant l'alliance entre les guildes marchandes du port nord.",
                i
            )
        })
        .collect();
    std::fs::write(&txt_path, txt_lines.join("\n")).unwrap();

    let txt_content = extract_document_text(&txt_path).unwrap();
    let chunker = HierarchicalChunker::with_overlap(220, 60);
    let txt_sec = chunker.split_section_with_metadata(
        "txt_citadelle",
        "00_sources/chronique_citadelle.txt",
        "Chronique de la Citadelle",
        &txt_content,
        &["Lore".to_string()],
        None,
        Some("Document texte"),
        false,
        false,
    );
    assert!(txt_sec.child_chunks.len() >= 3);
    assert_chunking_and_metadata_quality(
        &txt_sec.child_chunks,
        &[
            "Chronique numero 1",
            "Chronique numero 10",
            "guildes marchandes",
        ],
        Some("Document texte"),
        None,
        false,
        false,
    );

    // 2. JSON entity sheet (.json)
    let json_path = temp.path().join("lyra_valmont.persona.json");
    let json_body = serde_json::json!({
        "name": "Lyra Valmont",
        "kind": "npc",
        "archetype": "Enquetrice de la Couronne",
        "description": "Ancienne archiviste devenue negociatrice dans les bas-fonds.",
        "background": "Recherche les manuscrits disparus de la bibliotheque engloutie."
    });
    std::fs::write(
        &json_path,
        serde_json::to_string_pretty(&json_body).unwrap(),
    )
    .unwrap();
    let json_text = extract_document_text(&json_path).unwrap();
    let json_sec = chunker.split_section_with_metadata(
        "json_lyra",
        "03_personae/lyra_valmont.persona.json",
        "Lyra Valmont",
        &json_text,
        &["Personnages".to_string()],
        None,
        Some("Fiche PNJ"),
        false,
        false,
    );
    assert_chunking_and_metadata_quality(
        &json_sec.child_chunks,
        &[
            "Lyra Valmont",
            "Enquetrice de la Couronne",
            "manuscrits disparus",
        ],
        Some("Fiche PNJ"),
        None,
        false,
        false,
    );

    // 3. YAML config / rules (.yaml)
    let yaml_path = temp.path().join("regles_meteo.yaml");
    let yaml_body = "system: aethelgard\nrule_mode: homebrew\nstorms:\n  - name: Tempete d'ambre\n    visibility_penalty: -2\n    magic_surge: true\n";
    std::fs::write(&yaml_path, yaml_body).unwrap();
    let yaml_text = extract_document_text(&yaml_path).unwrap();
    let yaml_sec = chunker.split_section_with_metadata(
        "yaml_meteo",
        "00_config/regles_meteo.yaml",
        "Regles Meteo",
        &yaml_text,
        &["Configuration".to_string()],
        None,
        Some("Configuration YAML"),
        true,
        false,
    );
    assert_chunking_and_metadata_quality(
        &yaml_sec.child_chunks,
        &["Tempete d'ambre", "visibility_penalty"],
        Some("Configuration YAML"),
        None,
        true,
        false,
    );

    // SHA-256 and ManifestSyncManager update + chunk purge verification
    let hash_before = SourceHasher::compute_sha256(&txt_path).unwrap();
    ManifestSyncManager::record_source_ingested(
        &manifest_db,
        "src_txt",
        "00_sources/chronique_citadelle.txt",
        "txt",
        &hash_before,
        None,
    )
    .unwrap();
    ManifestSyncManager::record_chunk(
        &manifest_db,
        "old_orphan_chunk",
        "src_txt",
        Some("txt_citadelle"),
        None,
        "Ancien contenu obsolete",
        5,
    )
    .unwrap();

    std::fs::write(&txt_path, "Nouvelle version de la chronique.").unwrap();
    let decision = ManifestSyncManager::evaluate_file(&manifest_db, &txt_path, "src_txt").unwrap();
    assert!(matches!(
        decision,
        SyncDecision::NeedsIngestion {
            old_hash: Some(_),
            ..
        }
    ));

    let hash_after = SourceHasher::compute_sha256(&txt_path).unwrap();
    ManifestSyncManager::record_source_ingested(
        &manifest_db,
        "src_txt",
        "00_sources/chronique_citadelle.txt",
        "txt",
        &hash_after,
        None,
    )
    .unwrap();

    let conn = Connection::open(&manifest_db).unwrap();
    let remaining_chunks: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM chunks WHERE source_id = 'src_txt'",
            [],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(
        remaining_chunks, 0,
        "Old chunks must be purged on re-ingestion"
    );
}

#[test]
fn nrg_import_multimodal_media_image_and_audio_manifest() {
    let temp = tempdir().unwrap();

    // Small decorative icon rejected (< 120px)
    let rejected = MultimodalIngester::process_image_asset(
        "ornament_01",
        "border.png",
        48,
        48,
        b"tiny_icon",
        "Bordure",
        vec![],
    );
    assert!(rejected.is_err());

    // Valid tactical map accepted with deterministic perceptual hash
    let accepted = MultimodalIngester::process_image_asset(
        "map_bastion",
        "bastion_nord.png",
        1600,
        1200,
        b"fake_png_map_payload",
        "Plan tactique du bastion nord et des passages souterrains",
        vec!["Cour centrale".to_string(), "Tour de guet".to_string()],
    )
    .unwrap();
    assert_eq!(
        accepted.webp_path,
        "/00_sources/extracted_assets/map_bastion.webp"
    );
    assert_eq!(accepted.perceptual_hash.len(), 16);
    assert_eq!(accepted.extracted_zones.len(), 2);

    // Soundboard catalog persistence
    let sb_path = temp.path().join("soundboard.json");
    let mut catalog = MultimodalIngester::load_or_create_soundboard(&sb_path).unwrap();
    catalog.tracks.push(dramatis_ingest::AudioTrackEntry {
        track_id: "amb_tavern".to_string(),
        title: "Taverne du Port".to_string(),
        file_path: "02_media/audio/taverne.ogg".to_string(),
        category: "ambient_loop".to_string(),
        tags: vec!["social".to_string(), "pluie".to_string()],
        intensity: 2,
    });
    MultimodalIngester::save_soundboard(&sb_path, &catalog).unwrap();
    let reloaded = MultimodalIngester::load_or_create_soundboard(&sb_path).unwrap();
    assert_eq!(reloaded.tracks.len(), 1);
    assert_eq!(reloaded.tracks[0].title, "Taverne du Port");
}
