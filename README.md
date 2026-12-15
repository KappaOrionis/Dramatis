# Dramatis — Agentic Tabletop RPG Harness & World Engine

**Dramatis** (`v2.1.0`) est un moteur de jeu de rôle sur table local-first **100 % Rust** (`dramatisd` : Axum + Tokio + Tantivy + SQLite + Rhai + PyMuPDF/WinRT OCR) couplé à une interface Web réactive embarquée (`web-ui`).

Il permet à un Maître du Jeu et à sa table de centraliser leurs manuels, fiches de campagne, notes de wiki, personnages, créatures et sessions VTT dans des univers cloisonnés, assistés par un harnais de **8 agents spécialisés** fonctionnant aussi bien **100 % hors-ligne (`llama.cpp`)** qu'en mode hybride Cloud.

---

## Principes Architecturaux

1. **Séparation Récit / Loi (`Narration vs Machina`)** : les LLM ne calculent jamais les dés, seuils, dégâts ou coûts d'XP. Le moteur déterministe Rust (`dramatis-machina`, scripts `Rhai` sandboxés, `tables.sqlite`) détient le monopole mathématique ; l'IA formule uniquement la narration et la synthèse documentaire.
2. **Étanchéité des Théâtres (`Theater Isolation`)** : chaque univers vit dans son propre conteneur `workspaces/<Nom>.dramatis/` (sources, index Tantivy, SQLite, personae, historique). Aucune fuite de données entre deux campagnes.
3. **Brouillard de Guerre Tri-Dimensionnel** : contrôle strict par rôle (`gm`, `co_gm`, `player`, `observer`), marqueurs `gm_only`, blocs `:::secret` et visibilité spatiale/planaire.
4. **Souveraineté des Données (`Local-First & Git-Native`)** : formats lisibles et versionnables (`.md`, `.yaml`, `.json`, `.sqlite`, `.rhai`), avec respect strict des zones protégées `<!-- LOCKED_BY_USER -->`.

---

## Capacités & Fonctionnalités Clés

### 1. L'Archiviste IA (`WF-01`) & Recherche Documentaire Hybride
- **Recherche Hybride + Priorisation Campagne** : interroge Tantivy BM25 bilingue, graphe de connaissances, scanner ligne-précis et tags sémantiques, en donnant **priorité aux fiches de campagne (`03_personae/` : PJ, PNJ, créatures, alliances) et notes wiki (`01_wiki/`)** avant les manuels officiels (`00_sources/`).
- **Citations cliquables exactes & Silence Documentaire** : renvoie vers le document et la page exacte (`• p. X` pour les PDF, `• l. X` pour les fichiers Markdown) avec conservation du titre hiérarchique de section (`[Section: ...]`). Déclare formellement un silence documentaire lorsqu'aucune source n'atteste un fait.
- **Mémoire de Conversation Longue (3 couches)** : fenêtre glissante de **6 tours** (`12` messages), synthèse cumulative automatique (`rolling_summary` au-delà de 12 messages) et suivi des entités actives (`active_entities`) pour résoudre les questions anaphoriques (*« sa fiche »*, *« ses sorts »*) sans perdre le fil.
- **Modes de raisonnement & traçabilité** : bascule **Rapide / Approfondi** mémorisée par utilisateur, sélection de modèle local/Cloud avec repli explicite (`fallback_reason`), mesure du temps de réponse (`response_time_ms`) et historique renommable/épinglable dans l'onglet **Historique**.

### 2. Ingestion Multi-Format & OCR (`WF-08`)
- Import de PDF (avec **OCR WinRT/PyMuPDF** intégré pour documents scannés), Markdown, TXT, JSON, YAML, DOCX et XLSX.
- Suivi d'avancement en direct des étapes d'import, déduplication SHA-256, génération de miniatures, statistiques par source et classification automatique par tags (`source_tags.yaml`).

### 3. Forge de Personnages, PNJ, Créatures & Alliances (`WF-04`)
- Découverte en 2 étapes et extraction assistée depuis vos manuels vers des fiches structurées (`03_personae/*.persona.json` + `.md` + `.psyche.json`), avec rendu de statblock dédié au système de jeu de l'univers.
- Gestion des Alliances/Covenants (`alliance.json`) et coffre de groupe (`party_ledger.json`).

### 4. Harnais des 8 Agents & Table Virtuelle (`WF-01` à `WF-08`)
- **Pôle Régie (Coulisses)** : L'Archiviste (`WF-01`), Le Scribe (`WF-02`), Le Légiste (`WF-03`), L'Intendant (`WF-04`), Le Dramaturge (`WF-05`), L'Ingesteur (`WF-08`).
- **Pôle Scène** : Le Metteur en Scène (`WF-06`), L'Acteur Bot PJ/PNJ (`WF-07`).
- Pipeline de validation 4 portes (`G1` Contrat → `G2` Épistémique → `G3` Machina → `G4` Approbation MJ).

### 5. Multi-Utilisateurs RBAC / ABAC & Catalogue LLM Dynamique
- Gestion des comptes utilisateurs, rôles par table (`gm`, `co_gm`, `player`, `observer`) et préférences mémorisées par utilisateur (`active_theater_id`, modèle et mode Archiviste favoris).
- Découverte dynamique `GET /api/llm/models` : détection des modèles locaux (`llama.cpp` actif + fichiers `./llm/models/*.gguf`) et sondage des catalogues **Google Gemini** et **OpenRouter** (`/models/user` → `/models`) lorsqu'une clé API est configurée dans **Paramètres**.

---

## Jeux & Éditions Validés

Le système de fiches et de règles ([`sheet_schema.rs`](file:///c:/Users/janvi/LocalRepository/Dramatis/crates/dramatis-core/src/sheet_schema.rs)) est verrouillé à la création de chaque univers :

| Jeu & Édition | Identifiant (`system_id`) | Fiches PJ structurées | Extracteur & Statblock | Statut |
| :--- | :--- | :---: | :---: | :--- |
| **Ars Magica 5e Édition** | `ars_magica_5e` | Oui (Identité hermétique, 8 Caractéristiques, 5 Techniques, 10 Formes, Compétences, Vertus/Vices, Grimoire, Blessures/Fatigue) | Oui (classification *Mage / Compagnon / Grog / Créature*) | **Validé en réel** (*Magi of Hermes*, *Core Rules*, *Grand Grimoire*) |
| **D&D 5e (Édition 2014)** | `dnd_5e_2014` | Oui (Identité & Défense 2014, 6 Caractéristiques, Sauvegardes, Compétences, Attaques & Incantations, Capacités) | Oui (Statblock officiel 1 & 2 colonnes, Actions légendaires, OCR PDF, Archiviste) | **Validé en réel** (*La Malédiction de Strahd*, *Xanathar*, *Manuel des Joueurs*, *Tasha*) |
| **D&D 5e (Édition 2024)** | `dnd_5e_2024` | Oui (schéma dédié 2024) | Oui (partage l'extracteur et le Statblock D&D 5e) | **Intégré** *(non testé sur PDF 2024)* |
| **Shadowrun 6e Édition** | `shadowrun_6e` | Oui (Métatype, Essence, Attributs, Compétences, Implants, Magie/Matrice, Véhicules/Drones, Moniteurs Physique & Étourdissant, Contacts) | Fiche visuelle inspirée du livre de base + extracteur étendu | **Validé en réel** (*sr6_01_shadowrun_6_web_v1.pdf*, *Feu Nourri*, *Body Shop*) |
| **Shadowrun : Anarchy** | `shadowrun_anarchy` | Oui (schéma dédié Anarchy) | Ancres de détection + repli LLM | **Intégré** *(non testé sur corpus Anarchy)* |
| **Fiche Générique** | `generic` | Oui (universel) | Repli LLM générique | **Intégré** *(fallback universel)* |

---

## Prérequis & Installation

### Installation Guidée (Recommandée pour Windows)

Un assistant interactif vérifie automatiquement l'ensemble des dépendances (Rust, Node.js, moteur `llama.cpp` adapté à votre GPU/CPU, modèles `.gguf`, interface Web) et vous demande **validation avant chaque téléchargement ou installation** :

- **En 1 clic** : double-cliquez sur [`run\install-dramatis.bat`](file:///c:/Users/janvi/LocalRepository/Dramatis/run/install-dramatis.bat)
- **Ou en PowerShell** :
```powershell
# Vérification et installation guidée (demande confirmation à chaque étape)
.\run\install-dramatis.ps1

# Diagnostic uniquement (aucun téléchargement)
.\run\install-dramatis.ps1 -CheckOnly
```

### Prérequis & Installation Manuelle (Utilisateurs Avancés)
- **Rust** (Edition 2021, `rustc 1.80+` / `cargo`)
- **Node.js & npm** (pour compiler l'interface Web dans `web-ui/`)
- **Pour le mode local IA (recommandé)** :
  - Binaire `llama-server.exe` (`llama.cpp`) placé dans `llm/bin/llama-server.exe`
  - Un modèle de chat `.gguf` (ex. `Qwen_Qwen3-8B-Q5_K_M.gguf` ou `Qwen3-8B-Q4_K_M.gguf`) et un modèle d'embeddings (`bge-m3-q8_0.gguf`) dans `llm/models/`

```powershell
# 1. Installer les dépendances et compiler l'interface Web
Set-Location web-ui
npm install
npm run build
Set-Location ..

# 2. Vérifier la compilation complète du workspace Rust
cargo check --workspace
```

---

## Démarrage & Guide d'Usage

### Lancement Tout-en-Un (Recommandé)
- **En 1 clic** : double-cliquez sur [`run\launch-dramatis.bat`](file:///c:/Users/janvi/LocalRepository/Dramatis/run/launch-dramatis.bat) (ou exécutez `.\run\launch-dramatis.ps1`).
  Ce script démarre automatiquement `llama.cpp` local (s'il est installé et inactif), lance `dramatis-server` et ouvre **`http://127.0.0.1:4780/`** dans votre navigateur.

### Lancement Séparé (Avancé)
1. **Inférence locale `llama.cpp`** (optionnel si mode Cloud) — Chat `:8080` (GPU) + Embeddings `:8081` (CPU) :
```powershell
.\run\start_llamacpp.ps1 -ChatModel ".\llm\models\Qwen_Qwen3-8B-Q5_K_M.gguf"
```
2. **Démon serveur Dramatis** (ou double-clic sur [`run\start-dramatis.bat`](file:///c:/Users/janvi/LocalRepository/Dramatis/run/start-dramatis.bat)) :
```powershell
cargo run -p dramatis-server
```
L'application Web et l'API REST sont alors accessibles sur **`http://127.0.0.1:4780/`**.

### 3. Prise en main dans l'interface
1. **Créer ou sélectionner un univers** depuis la bibliothèque d'accueil (en choisissant le `system_id` adapté : *Ars Magica 5e*, *D&D 5e*, *Shadowrun 6e*, etc.) et le niveau de confidentialité (`Local Strict` ou `Mode Hybride`).
2. **Importer vos sources** dans **Sources & Corpus** (PDF, Markdown, suppléments, feuilles de personnages). L'OCR se déclenche automatiquement si un PDF ne contient pas de couche texte exploitable.
3. **Créer ou extraire vos PJ / PNJ / Créatures** dans **Personnages** et **PNJ & Créatures**, et enrichir vos notes dans **Codex & Lore** (`01_wiki/`).
4. **Interroger L'Archiviste IA** :
   - L'onglet **Historique** permet de reprendre, renommer ou épingler vos conversations longues ; l'onglet **Sources** filtre les manuels officiels sans jamais masquer vos fiches de campagne et notes wiki.
   - Choisissez le mode **Rapide** ou **Approfondi** et le modèle local ou Cloud souhaité (configurable globalement dans **Paramètres → Fournisseurs & Presets**).
5. **Gérer les utilisateurs & rôles** dans **Paramètres → Utilisateurs & Tables** pour attribuer les accès `MJ`, `Co-MJ`, `Joueur` ou `Observateur`.

---

## Contrôles Qualité

```bash
cargo check --workspace
cargo test --workspace
cargo clippy --workspace --all-targets -- -D warnings
```

---

## Structure & Documentation Complémentaire

- **Architecture des 8 Agents & Workflows (`WF-01` à `WF-08`)** : [`docs/AGENT_WORKFLOWS.md`](file:///c:/Users/janvi/LocalRepository/Dramatis/docs/AGENT_WORKFLOWS.md)
- **Ontologie du Domaine & Formats de Persistance** : [`docs/ONTOLOGY.md`](file:///c:/Users/janvi/LocalRepository/Dramatis/docs/ONTOLOGY.md)
- **Sécurité RBAC / ABAC & Brouillard de Guerre** : [`docs/SECURITY_RBAC_ABAC.md`](file:///c:/Users/janvi/LocalRepository/Dramatis/docs/SECURITY_RBAC_ABAC.md)
- **Architecture Decision Records (ADR)** : [`docs/adr/README.md`](file:///c:/Users/janvi/LocalRepository/Dramatis/docs/adr/README.md)
- **Spécifications Produit & Gouvernance Agents** : [`PRD.md`](file:///c:/Users/janvi/LocalRepository/Dramatis/PRD.md) & [`AGENTS.md`](file:///c:/Users/janvi/LocalRepository/Dramatis/AGENTS.md)
