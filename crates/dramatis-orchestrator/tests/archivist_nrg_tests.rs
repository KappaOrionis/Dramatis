use serde_json::{json, Value};
use std::path::Path;
use tempfile::tempdir;

use dramatis_core::{Role, TheaterManifest, TheaterWorkspace};
use dramatis_orchestrator::{AgentId, ConfigRegistry, OrchestratorEngine, WorkflowRequest};

/// Creates an isolated theater workspace with `grounded_synthesis` disabled
/// so `WF-01` tests verify query analysis, retrieval, scoring, Fog of War,
/// and citations deterministically offline without touching a live LLM.
fn create_offline_archivist_theater(root: &Path, name: &str) {
    let manifest = TheaterManifest {
        name: name.to_string(),
        system_id: "Chroniques d'Aethelgard".to_string(),
        privacy_mode: Some("strict_local".to_string()),
        ..TheaterManifest::default()
    };
    TheaterWorkspace::create_new(root, manifest).unwrap();

    let mut wf = ConfigRegistry::builtin_workflow_default(AgentId::Archivist);
    for step in &mut wf.steps {
        if step.step_id == "grounded_synthesis" {
            step.enabled = false;
        }
    }
    ConfigRegistry::save_workflow_config(root, AgentId::Archivist, wf).unwrap();
}

async fn run_archivist(root: &Path, role: Role, query: &str, mode: &str) -> Value {
    let outcome = OrchestratorEngine::execute(WorkflowRequest {
        theater_id: "Aethelgard".to_string(),
        theater_root: root.to_path_buf(),
        workflow_id: "WF-01".to_string(),
        input: json!({
            "query": query,
            "reasoning_mode": mode,
            "deep_mode": mode != "fast",
        }),
        dry_run: true,
        role,
        runtime_override: Some(json!({
            "workflow_params": { "top_k_chunks": 6 }
        })),
    })
    .await
    .unwrap();
    outcome.output
}

#[tokio::test]
async fn nrg_archivist_diacritic_insensitive_and_multipage_archetypes_with_statblocks() {
    let temp = tempdir().unwrap();
    let root = temp.path().join("Aethelgard.dramatis");
    create_offline_archivist_theater(&root, "Chroniques d'Aethelgard");

    let archetypes = [
        (
            85,
            "GARDIEN",
            "Humain",
            "Protege ses compagnons avec un pavois runique et encaisse les assauts frontaux.",
        ),
        (
            86,
            "SENTINELLE",
            "Elfe",
            "Surveille les frontieres brumeuses grace a une perception aigue et un arc long.",
        ),
        (
            87,
            "ARTISAN",
            "Nain",
            "Assemble des automates a vapeur et repare l'equipement de campagne en plein combat.",
        ),
        (
            88,
            "ORATEUR",
            "Humain",
            "Negocie des treves difficiles grace a sa maitrise des dialectes et de l'etiquette.",
        ),
        (
            89,
            "PYROMANCIEN",
            "Orque",
            "Concentre la chaleur tellurique en lances incandescentes sur le champ de bataille.",
        ),
        (
            90,
            "PILOTE",
            "Humain",
            "Dirige des aeronefs legers et des chariots blindes a travers les gorges escarpees.",
        ),
        (
            91,
            "DUELISTE",
            "Elfe",
            "Pratique l'escrime ceremonielle et desarme ses adversaires avec precision.",
        ),
        (
            92,
            "INFILTRATEUR",
            "Elfe",
            "Traverse les forteresses silencieusement en usurpant des identites administratives.",
        ),
        (
            93,
            "ARTILLEUR",
            "Nain",
            "Manie des canons portatifs et des munitions perce-armure a longue distance.",
        ),
        (
            94,
            "TECHNOLIEUR",
            "Nain",
            "Ressent le flux des reseaux cristallins et commande aux esprits de cuivre.",
        ),
    ];

    let mut rulebook = String::from("# MANUEL DE BASE D'AETHELGARD\n\n");
    for (page, title, metatype, desc) in archetypes {
        rulebook.push_str(&format!(
            "[[PAGE {page}]]\nARCHÉTYPES // {title}\nMetatype : {metatype}\nCON\nAGI\nREA\nFOR\nVOL\nLOG\nINT\nCHA\nATO\nMAG\nESS\n5\n4\n4\n3\n5\n4\n4\n3\n2\n5\n6\nInitiative/Actions : 9 + 2D6 / 1 Majeure, 3 Mineures\nMoniteur d'états : 10/10\nCompétences actives : Athlétisme 4, Perception 4, Survie 3\nPriorités : Métatype C, Attributs A, Compétences B\n\n### {title}\n{desc}\n\n"
        ));
    }
    std::fs::write(root.join("00_sources").join("manuel_base.md"), &rulebook).unwrap();

    // Competing supplement mentioning "forces" and "faiblesses" on a gang subtype
    let supplement = "[[PAGE 42]]\nGANGS DU PORT\nCes profils secondaires decrivent des archétypes de brigands avec leurs forces et leurs faiblesses en embuscade nocturne.\n\n";
    std::fs::write(
        root.join("00_sources").join("supplement_brigands.md"),
        supplement,
    )
    .unwrap();

    // 1. Deep count query WITHOUT accents ("archetypes" vs "ARCHÉTYPES")
    let out_count =
        run_archivist(&root, Role::Gm, "Combien d'archetypes officiels ?", "deep").await;
    assert_eq!(out_count["documentary_silence"], json!(false));
    assert_eq!(out_count["found_facts"], json!(true));

    let count_citations = out_count["citations"].as_array().unwrap();
    let count_pages: Vec<u64> = count_citations
        .iter()
        .filter(|c| {
            c["source_file"]
                .as_str()
                .unwrap_or("")
                .contains("manuel_base")
        })
        .filter_map(|c| c["page_number"].as_u64())
        .collect();
    for p in 85u64..=94 {
        assert!(
            count_pages.contains(&p),
            "Expected archetype page {} in manuel_base citations, got {:?}",
            p,
            count_pages
        );
    }

    // 2. Fast list query with qualifiers ("forces", "faiblesses", "officiels")
    let out_list = run_archivist(
        &root,
        Role::Gm,
        "liste moi les archetypes officiels et donne les forces et faiblesses de chacun",
        "fast",
    )
    .await;
    assert_eq!(out_list["documentary_silence"], json!(false));
    let list_citations = out_list["citations"].as_array().unwrap();
    let manual_hits = list_citations
        .iter()
        .filter(|c| {
            c["source_file"]
                .as_str()
                .unwrap_or("")
                .contains("manuel_base")
        })
        .count();
    assert!(
        manual_hits >= 8,
        "Expected at least 8 pages from manuel_base for list query, got {}",
        manual_hits
    );
}

#[tokio::test]
async fn nrg_archivist_house_rule_priority_vs_official_and_pc_sheet() {
    let temp = tempdir().unwrap();
    let root = temp.path().join("HouseRuleTest.dramatis");
    create_offline_archivist_theater(&root, "Test Règles Maisons");

    // Official rulebook rule on initiative
    std::fs::write(
        root.join("00_sources").join("regles_officielles.md"),
        "[[PAGE 12]]\n# Initiative Officielle\nSelon les regles officielles du manuel de base, l'initiative initiale vaut Reaction + Intuition + 1D6 pour chaque combattant.\n",
    )
    .unwrap();

    // House rule overriding initiative in 01_wiki/regles/
    let wiki_rules_dir = root.join("01_wiki").join("regles");
    std::fs::create_dir_all(&wiki_rules_dir).unwrap();
    std::fs::write(
        wiki_rules_dir.join("initiative_maison.md"),
        "# Initiative — Règle Maison\n#regle-maison\nDans notre campagne, l'initiative se calcule avec Volonte + Intuition + 2D6 afin de reduire l'alea au premier tour.\n",
    )
    .unwrap();

    // Campaign PC sheet mentioning generic rule terms ("initiative", "force", "archetype")
    std::fs::write(
        root.join("03_personae").join("lyra_valmont.persona.json"),
        serde_json::to_string_pretty(&json!({
            "name": "Lyra Valmont",
            "kind": "pc",
            "archetype": "Enquetrice",
            "description": "Enquetrice rapide dotee d'une excellente initiative en duel et d'une grande force morale.",
            "background": "Ancienne archiviste de la citadelle du Nord."
        }))
        .unwrap(),
    )
    .unwrap();

    // General rules question -> house rule #1, official rule present, PC sheet must NOT rank #1
    let out_rule =
        run_archivist(&root, Role::Gm, "Comment fonctionne l'initiative ?", "fast").await;
    assert_eq!(out_rule["documentary_silence"], json!(false));
    let cits = out_rule["citations"].as_array().unwrap();
    assert!(!cits.is_empty());
    let top_src = cits[0]["source_file"].as_str().unwrap_or("");
    assert!(
        top_src.contains("initiative_maison.md"),
        "Expected house rule to rank #1, got: {}",
        top_src
    );
    assert!(
        cits.iter().any(|c| c["source_file"]
            .as_str()
            .unwrap_or("")
            .contains("regles_officielles.md")),
        "Expected official rule to also be cited"
    );

    // Explicit PC name question -> lyra_valmont.persona.json ranks #1
    let out_pc = run_archivist(&root, Role::Gm, "Qui est Lyra Valmont ?", "fast").await;
    assert_eq!(out_pc["documentary_silence"], json!(false));
    let pc_cits = out_pc["citations"].as_array().unwrap();
    assert!(
        pc_cits[0]["source_file"]
            .as_str()
            .unwrap_or("")
            .contains("lyra_valmont.persona.json"),
        "Expected PC sheet to rank #1 when queried by name, got: {:?}",
        pc_cits[0]
    );
}

#[tokio::test]
async fn nrg_archivist_epistemic_fog_of_war_and_documentary_silence() {
    let temp = tempdir().unwrap();
    let root = temp.path().join("FogTest.dramatis");
    create_offline_archivist_theater(&root, "Test Brouillard de Guerre");

    std::fs::write(
        root.join("00_sources").join("chronique.md"),
        "[[PAGE 5]]\n# La Tour de Verre\nLa Tour de Verre domine le port libre d'Aethelgard depuis trois siecles.\n\n:::secret gm_only\nLe sous-sol de la Tour de Verre renferme le Sceau d'Obsidienne vole au Conseil.\n:::\n",
    )
    .unwrap();

    std::fs::write(
        root.join("03_personae").join("complot_secret.persona.md"),
        "---\ngm_only: true\n---\n# Conspiration de l'Obsidienne\nLe gouverneur est un agent double du Cercle Noir.\n",
    )
    .unwrap();

    // Player sees public lore about Tour de Verre, NEVER the :::secret gm_only content
    let player_out =
        run_archivist(&root, Role::Player, "Parle moi de la Tour de Verre", "fast").await;
    assert_eq!(player_out["documentary_silence"], json!(false));
    let player_dump = serde_json::to_string(&player_out).unwrap();
    assert!(player_dump.contains("port libre"));
    assert!(!player_dump.contains("Sceau d'Obsidienne"));

    // Player asking about the gm_only persona gets documentary silence (no leak!)
    let player_secret =
        run_archivist(&root, Role::Player, "Conspiration de l'Obsidienne", "fast").await;
    assert_eq!(player_secret["documentary_silence"], json!(true));
    assert!(!serde_json::to_string(&player_secret)
        .unwrap()
        .contains("Cercle Noir"));

    // GM can retrieve the gm_only secret cleanly
    let gm_secret = run_archivist(&root, Role::Gm, "Conspiration de l'Obsidienne", "fast").await;
    assert_eq!(gm_secret["documentary_silence"], json!(false));
    assert!(serde_json::to_string(&gm_secret)
        .unwrap()
        .contains("Cercle Noir"));

    // Unattested query triggers strict documentary silence
    let silence = run_archivist(
        &root,
        Role::Gm,
        "Quelles sont les regles de navigation spatiale interstellaire ?",
        "fast",
    )
    .await;
    assert_eq!(silence["documentary_silence"], json!(true));
    assert_eq!(silence["found_facts"], json!(false));
}
