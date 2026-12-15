# Dramatis — Agentic Tabletop RPG Harness & World Engine

**Dramatis** (`v2.1.0`) est un serveur local-first 100 % Rust (`dramatisd` : Axum + Tokio + Tantivy + SQLite + Rhai + PyMuPDF/WinRT OCR) couplé à une interface Web réactive embarquée (`web-ui`).

---

## Jeux & Éditions Validés

Le système de fiches et de règles ([`sheet_schema.rs`](file:///c:/Users/janvi/LocalRepository/Dramatis/crates/dramatis-core/src/sheet_schema.rs)) est verrouillé à la création de chaque univers :

| Jeu & Édition | Identifiant (`system_id`) | Fiches PJ structurées | Extracteur & Statblock | Statut |
| :--- | :--- | :---: | :---: | :--- |
| **Ars Magica 5e Édition** | `ars_magica_5e` | Oui (Identité hermétique, 8 Caractéristiques, 5 Techniques, 10 Formes, Compétences, Vertus/Vices, Grimoire, Blessures/Fatigue) | Oui (classification *Mage / Compagnon / Grog / Créature*) | **Validé en réel** (*Magi of Hermes*, *Core Rules*, *Grand Grimoire*) |
| **D&D 5e (Édition 2014)** | `dnd_5e_2014` | Oui (Identité & Défense 2014, 6 Caractéristiques, Sauvegardes, Compétences, Attaques & Incantations, Capacités) | Oui (Statblock officiel 1 & 2 colonnes, Actions légendaires, OCR PDF, Archiviste) | **Validé en réel** (*La Malédiction de Strahd*, *Xanathar*, *Manuel des Joueurs*, *Tasha*) |
| **D&D 5e (Édition 2024)** | `dnd_5e_2024` | Oui (schéma dédié 2024) | Oui (partage l'extracteur et le Statblock D&D 5e) | **Intégré** *(non testé sur PDF 2024)* |
| **Shadowrun 6e Édition** | `shadowrun_6e` | Oui (Métatype, Essence, Attributs, Compétences, Implants, Moniteurs Physique & Étourdissant) | Ancres de détection + repli LLM | **Intégré** *(non testé sur corpus SR6)* |
| **Shadowrun : Anarchy** | `shadowrun_anarchy` | Oui (schéma dédié Anarchy) | Ancres de détection + repli LLM | **Intégré** *(non testé sur corpus Anarchy)* |
| **Fiche Générique** | `generic` | Oui (universel) | Repli LLM générique | **Intégré** *(fallback universel)* |

---

## Démarrage Rapide

```powershell
# 1. Lancer les serveurs LLM locaux (Qwen3-8B Chat :8080 + bge-m3 Embeddings :8081)
.\run\start_llamacpp.ps1 -ChatModel ".\llm\models\Qwen_Qwen3-8B-Q5_K_M.gguf"

# 2. Construire l'interface Web (embarquée via rust-embed)
Set-Location web-ui
npm run build

# 3. Lancer le démon serveur Dramatis (http://127.0.0.1:4780/)
cargo run -p dramatis-server
```

---

## Contrôles Qualité

```bash
cargo check
cargo test
cargo clippy --workspace --all-targets -- -D warnings
```
