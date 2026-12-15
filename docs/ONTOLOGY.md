# Ontologie du Système Dramatis (v2.1)
*The Agentic Tabletop RPG Harness & World Engine*

> *« Narration vs Machina : La plume pour l'esprit, l'acier pour la loi. »*

Ce document formalise l'**ontologie complète de Dramatis** : la taxonomie des entités, leurs propriétés intrinsèques, leurs relations d'héritage, d'appartenance et d'interaction, ainsi que les axiomes fondamentaux qui régissent la simulation de jeux de rôle sur table.

---

## 1. Principes Fondateurs & Axiomes Ontologiques

1. **Axiome de Séparation Duale (`Narration vs Machina`)** :
   L'ontologie sépare strictement le domaine de la **Loi Mathématique** (*Machina*, déterministe, immuable, calculé en Rust/Rhai/SQLite) et le domaine de la **Formulation Sémantique** (*Narration*, interprétatif, génératif, exprimé par les LLM et les humains).
2. **Axiome d'Étanchéité Spatiale (`Theater Isolation`)** :
   L'univers racine est un `TheaterWorkspace`. Aucun état de jeu, chunk vectoriel, arête de graphe ou fiche ne traverse la frontière d'un Théâtre sans instanciation explicite.
3. **Axiome de Vérité Stratifiée (`Epistemic Stratification & Fog of War`)** :
   Toute entité et fait ontologique est assujetti à un niveau de canon (`CanonLevel`) et à un prisme de visibilité tridimensionnel : **Cognitif** (`Visibility` / `:::secret`), **Spatial** (`ZoneId` / Ligne de vue) et **Planaire** (`Physical`, `Astral`, `MatrixVr`, `MatrixAr`).

---

## 2. Graphe Conceptuel Global de l'Ontologie

```mermaid
erDiagram
    USER_PROFILE ||--|| USER_PREFERENCES : "configure (users.sqlite)"
    USER_PROFILE }o--o{ THEATER : "accede via THEATER_MEMBERSHIP"
    USER_PROFILE ||--o{ ARCHIVIST_CONVERSATION : "possede (ABAC)"

    THEATER ||--o{ SOURCE_DOCUMENT : "contient (00_sources)"
    THEATER ||--|| SOURCE_TAG_CATALOG : "classifie (source_tags.yaml)"
    THEATER ||--o{ WIKI_NODE : "indexe (01_wiki)"
    THEATER ||--|| SYSTEM_SCHEMA : "gouverne par (02_machina)"
    THEATER ||--o{ PERSONA : "abrite (03_personae)"
    THEATER ||--o{ ALLIANCE : "regroupe (03_personae)"
    THEATER ||--o{ ARCHIVIST_CONVERSATION : "archive (archivist_history.sqlite)"
    THEATER ||--o{ PLAY_CAMPAIGN : "met en scene (05_plays)"
    THEATER ||--|| CHRONOS_CLOCK : "progresse via"

    ARCHIVIST_CONVERSATION ||--o{ ARCHIVIST_MESSAGE : "contient"
    WIKI_NODE }o--o{ WIKI_NODE : "relie (AutoWikilinker / kg_edges)"

    PERSONA ||--|| PSYCHE_PROFILE : "possede (.psyche.json)"
    PERSONA ||--|| CONDITION_MONITOR : "suit l'integrite"
    PERSONA }o--o{ ALLIANCE : "membre de"

    PLAY_CAMPAIGN ||--o{ SCENE_NODE : "structure nodale"
    PLAY_CAMPAIGN ||--o{ SCENE_CLOCK : "tension (horloges)"
    PLAY_CAMPAIGN ||--|| SESSION_EVENT_LOG : "journalise append-only (jsonl)"

    SCENE_NODE ||--o{ ZONE_TOPOLOGY : "amenage l'espace"
    SCENE_NODE ||--o{ STAGE_CHANNEL : "ouvre les flux (5 canaux)"

    STAGE_CHANNEL ||--o{ INTERCEPTION_HOOK : "surveille par (Snoop/Eavesdrop)"

    AGENT_HARNESS ||--o{ MCP_TOOL : "outille par (8 agents)"
    AGENT_HARNESS }|--|| PLAY_CAMPAIGN : "participe sous AgentContextView"
```

---

## 3. Les 7 Pôles Ontologiques Majeurs

### 3.1 Pôle 1 : Espace Racine & Canon (`THEATER & KNOWLEDGE`)

#### `TheaterWorkspace`
* **Définition** : Racine d'isolation absolue d'un univers fictionnel (`*.dramatis`).
* **Propriétés** :
  * `id`: Identifiant unique (ex. `ArsMagica.dramatis`, `Shadowrun6e.dramatis`).
  * `name`: Libellé de l'univers.
  * `system_id`: Schéma de règles verrouillé à la création (`ars_magica_5e`, `dnd_5e_2014`, `dnd_5e_2024`, `shadowrun_6e`, `shadowrun_anarchy`, `generic`).
  * `privacy_mode`: Mode de confidentialité (`strict_local` interdisant tout appel Cloud externe, ou `hybrid`).
  * `default_language`: Code langue canonique (`fr`, `en`).
  * `git_repository`: Historique versionné des snapshots atomiques.

#### `SourceDocument` & `SourceTagCatalog`
* **Définition** : Artefact brut ingéré dans `/00_sources` (PDF, Markdown, DOCX, XLSX, TXT, JSON, YAML) et métadonnées d'index (`source_meta_cache`, OCR WinRT/PyMuPDF, miniatures) associées au catalogue de tags sémantiques `00_config/source_tags.yaml` (`SourceTagRegistry`).
* **Propriétés** : `doc_id`, `sha256_hash`, `file_type`, `ingestion_timestamp`, `tags` (`core_rules`, `magic_grimoire`, `bestiary_npcs`, `lore_setting`, `adventures`, `sheets_aids`, `gm_secret`, plus tags personnalisés).

#### `WikiNode` (Entité du Graphe de Connaissances)
* **Définition** : Fiche encyclopédique structurée dans `/01_wiki` (exploitée **prioritairement** avec `03_personae/` avant `00_sources/` par l'Archiviste).
* **Propriétés** :
  * `id` & `title`: Identifiant canonique et titre affiché.
  * `category`: Taxonomie fermée (`lieux`, `factions`, `concepts`, `objets`, `pnj`, `bestiaire`, `histoire`).
  * `canon_level`: Niveau de vérité épistémique :
    * `Official`: Établi par les manuels officiels (Règles fondamentales).
    * `CampaignFact`: Fait avéré vécu lors des séances de jeu.
    * `Homebrew`: Règle maison ou extension de l'univers.
    * `CampaignRumor`: Information incertaine sujette à caution.
  * `visibility`: Règle de masquage (`Public`, `GmOnly`, `Targeted(Actors)`).
  * `locked_sections`: Segments balisés `<!-- LOCKED_BY_USER -->` protégés contre toute réécriture par les agents IA.

#### `ArchivistConversation` & `ArchivistMessageRecord` (`archivist_history.sqlite`)
* **Définition** : Fils de discussion persistants par univers et par utilisateur (`04_index/archivist_history.sqlite`), dotés d'une mémoire longue en 3 couches.
* **Propriétés** :
  * `ArchivistConversation` : `id`, `user_id`, `title` (renommable), `pinned`, `rolling_summary` (synthèse cumulative automatique au-delà de 12 messages), `active_entities_json` (jusqu'à 6 entités actives du fil).
  * `ArchivistMessageRecord` : `id`, `conversation_id`, `role`, `content`, `model_used`, `citations_json` (`p. X` PDF / `l. X` Markdown), `documentary_silence`, `response_time_ms`.

#### `UserProfile`, `UserPreferences` & `TheaterMembership` (`users.sqlite`)
* **Définition** : Identité, préférences UX et droits RBAC/ABAC transverses (`users.sqlite`, détaillés dans [`SECURITY_RBAC_ABAC.md`](file:///c:/Users/janvi/LocalRepository/Dramatis/docs/SECURITY_RBAC_ABAC.md)).
* **Propriétés** :
  * `UserProfile` : `user_id`, `username`, `display_name`, `avatar_color`, `default_role` (`gm`, `co_gm`, `player`, `observer`).
  * `UserPreferences` : `ui_locale`, `sidebar_collapsed`, `pinned_theater_id`, `active_theater_id`, `archivist_default_model`, `archivist_deep_mode` (`Rapide` / `Approfondi`), `archivist_history_turns`, `audio_enabled`.
  * `TheaterMembership` : surcharge de rôle par `(user_id, theater_id)`.

---

### 3.2 Pôle 2 : La Règle Déterministe (`MACHINA`)

#### `SystemSchema`
* **Définition** : Méta-déclaration agnostique des lois mathématiques du système (`02_machina/system_schema.json`).
* **Propriétés** :
  * `dice_mechanic`: Mécanique fondamentale (`d20`, `1d10_stress_and_simple`, `d6_pool_hits_5_6`, `2d12`, `d100`).
  * `characteristics` & `skills`: Liste typée des attributs et compétences.
  * `condition_monitors`: Types de jauges de santé et paliers de malus.
  * `planes`: Plans dimensionnels existants (`Physical`, `Astral`, `MatrixVr`, `MatrixAr`).

#### `RhaiFormula` & `TableMetadata`
* **Définition** : Algorithmes déterministes compilés dans `02_machina/formulas.rhai` et tables matricielles de `tables.sqlite`.
* **Capacités** :
  * Exécution sandboxée sans accès disque ni réseau non contrôlé.
  * Fonctions natives injectées : `roll(expression)`, `sql_lookup(table, target_col, key_col, key_val)`.

---

### 3.3 Pôle 3 : Le Temps & l'Usure (`CHRONOS`)

#### `ChronosClock`
* **Définition** : Moteur de temporalité fictionnelle gouvernant la campagne.
* **Propriétés** :
  * `current_timestamp_seconds`: Temps universel de jeu.
  * `calendar_system`: Calendrier (`Gregorian`, `HermeticSeasons`, `CyberpunkSeconds`).
  * `current_season`: Cycle saisonnier (`Spring`, `Summer`, `Autumn`, `Winter`).
* **Relations** :
  * Déclenche les `TimeHooks` lors de l'avancement saisonnier (avancement d'âge, coûts d'entretien de Covenant, cicatrisation, loyers).

---

### 3.4 Pôle 4 : Les Êtres & Collectifs (`PERSONA FORGE`)

#### `Persona` (Architecture à Triple Facette)
1. **Facette Légale (`persona.json`)** :
   * Attributs, compétences, arts, implants, sorts.
   * `condition_monitors` : Jauges de dégâts Physique / Étourdissant avec calcul déterministe des malus.
   * `essence` : Intégrité bio-métal exacte au centième près (ex. `6.00 - sum(cyberware)`).
2. **Facette Littéraire (`persona.md`)** :
   * Biographie, serments, descriptions sensorielles avec protection `LOCKED_BY_USER`.
3. **Facette Cognitive & Vocale (`psyche.json`)** :
   * Profil psychologique (`temperament`, `agenda`, `speech_register`).
   * `VoiceConfig` : Voix de synthèse TTS assignée pour le mixeur `Vox`.
   * `secrets_known` : Liste d'identifiants de secrets débloqués dans le brouillard de guerre.

#### `Alliance` (`Covenant` / Cellule / Syndicat)
* **Définition** : Entité collective abritant les personnages.
* **Propriétés** :
  * `aura_level` & `aura_type`: Intensité mystique ou sécuritaire du lieu.
  * `vis_stocks`: Stocks de ressources précieuses (Vis, Nuyens, Éther).
  * `laboratories`: Laboratoires de recherche artisanale (`Artificer`).
  * `library`: Grimoires (`Summae`, `Tractatus`) et fiches techniques.

#### `PartyLedger`
* **Définition** : Coffre d'équipe traçant les finances partagées, inventaires collectifs, dettes et niveau de notoriété (*Heat / Street Cred*).

---

### 3.5 Pôle 5 : La Scène & la Table Virtuelle (`STAGE MANAGER`)

#### `PlayCampaign` & `SceneNode`
* **Définition** : Instance d'aventure structurée en graphe nodal d'enjeux.
* **Composants** :
  * `world_state_delta` : Overlay d'état non-destructif modifiant l'univers sans corrompre le canon racine.
  * `SceneClock` : Horloge de tension segmentée (ex. 4, 6 ou 8 segments d'alerte).
  * `SessionEventLog` : Journal immuable append-only (`session_logs.jsonl`) permettant le **Rewind** temporel déterministe.

#### `ZoneTopology` & `TacticalTag`
* **Définition** : Découpage spatial de la scène tactique.
* **Propriétés** :
  * `ZoneId` : Identifiant de zone (ex. `zone-sanctuaire-haut`, `zone-parvis-bas`).
  * `TacticalTag` : Modificateurs environnementaux (`CoverLight`, `CoverHeavy`, `Darkness`, `HermeticAura(5)`).
  * `PlanarLayer` : Plan actif de l'acteur (`Physical`, `Astral`, `MatrixVr`, `MatrixAr`).

#### `StageChannel` (Les 5 Espaces Privés)
* `#zone-*` : Discussion ouverte aux acteurs présents dans la même zone physique.
* `#whisper-gm-*` : Aparté secret entre le MJ et un acteur précis.
* `#parley-*` : Négociation discrète entre deux ou plusieurs acteurs spécifiques.
* `#net-*` : Réseau cybernétique, commlink ou lien télépathique.
* `#ooc-lounge` : Échanges hors-rôle (Out Of Character).

#### `InterceptionHook`
* **Définition** : Règle déterministe de surveillance passive.
* **Types** :
  * `Eavesdrop` : Écoute physique clandestine dans une zone adjacente.
  * `MatrixSnoop` : Interception de paquets réseau chiffrés sur la grille matricielle.

---

### 3.6 Pôle 6 : Le Swarm des 8 Agents du Harnais (`AGENTS`)

```mermaid
flowchart TD
    subgraph Regie ["Pôle Régie (Coulisses)"]
        ARCH["dramatis.archivist (L'Archiviste)
        • RAG Hybride RRF & Priorité Campagne
        • Mémoire 3 couches & Citations p. X / l. X"]
        SCRIBE["dramatis.scribe (Le Scribe)
        • Résolution d'entités
        • Auto-Wikilinking
        • Chroniqueur de Mystères"]
        ARBITER["dramatis.arbiter (Le Légiste)
        • Sandbox Rhai & SQL
        • Verdicts déterministes
        • Monte-Carlo"]
        STEWARD["dramatis.steward (L'Intendant)
        • Fiches Personae
        • Alliances & Downtime
        • Atelier Artificer"]
        PLAYWRIGHT["dramatis.playwright (Le Dramaturge)
        • Noeuds narratifs
        • Horloges de tension"]
        INGESTER["dramatis.ingester (L'Ingesteur)
        • Pipeline WF-08 Multi-Format & OCR
        • SHA-256 & Attribution de Tags"]
    end

    subgraph Scene ["Pôle Scène (Plateau & Table Virtuelle)"]
        DIRECTOR["dramatis.director (Le Metteur en Scène)
        • Cadrage narratif
        • Traduction littéraire des verdicts
        • Contrôleur Vox"]
        ACTOR["dramatis.actor (L'Acteur Bot PJ/PNJ)
        • Filtre AgentContextView
        • Intention déclarative"]
    end

    INGESTER --> ARCH
    ARCH --> SCRIBE
    ARBITER --> DIRECTOR
    STEWARD --> ARBITER
    PLAYWRIGHT --> DIRECTOR
    DIRECTOR --> ACTOR
```

---

### 3.7 Pôle 7 : La Passerelle d'Inférence (`SOUFFLEUR`)

#### `SouffleurGateway`
* **`AgentRoutingMatrix`** : Assignation granulaire d'un profil LLM par agent du harnais (résolution 4 niveaux via `ConfigRegistry`).
* **Découverte Dynamique (`GET /api/llm/models`)** : Sondage automatique du modèle local `llama.cpp` (`/v1/models` puis `/props`), scan de `./llm/models/*.gguf`, et interrogation parallèle des catalogues Cloud **Google Gemini** (`/models`) et **OpenRouter** (`/models/user` → `/models`) filtrés sur le chat textuel.
* **`ContextBudgeter`** : Comptage exact en tokens `tiktoken-rs` et élagage FIFO du contexte.
* **`McpToolSpec`** : Schémas JSON stricts validant et contraignant la sortie des agents.
* **`FallbackEngine`** : Bascule automatique vers le modèle local résolu puis vers la synthèse déterministe hors-ligne, avec journalisation et remontée UI explicite de `fallback_reason` et `response_time_ms`.

---

## 4. Cycle de Vie d'une Action Ontologique (Exemple Typique)

```mermaid
sequenceDiagram
    autonumber
    actor Joueur as Joueur / Acteur Bot
    participant Scène as StageResolutionGate
    participant Légiste as dramatis.arbiter (Machina)
    participant Tables as tables.sqlite / Rhai
    participant Journal as session_logs.jsonl
    participant MJ as dramatis.director (Metteur en Scène)

    Joueur->>Scène: Émet [Intention Mécanique] (Sort, Tir, Esquive)
    Scène->>Légiste: Requête de verdict mathématique
    Légiste->>Tables: sql_lookup(...) & exécution formule Rhai
    Tables-->>Légiste: Seuil et modificateurs calculés
    Légiste->>Légiste: roll("1d10s") ou pool de dés déterministe
    Légiste-->>Scène: Verdict mathématique strict (Marge, Dégâts, Échecs)
    Scène->>Journal: Append-only event (Horodaté, Immuable)
    Scène->>MJ: Transmission du verdict déterministe
    MJ-->>Joueur: Description littéraire & déclenchement SFX Vox
```

---

## 5. Matrice Récapitulative des Formats de Persistance

| Entité Ontologique | Fichier Disque / Format | Règle de Modification |
| :--- | :--- | :--- |
| Configuration Théâtre | `theater.yaml` | Écriture humaine / Snapshots Git |
| Règles & Méta-Modèle | `02_machina/system_schema.json` | Déclaratif immuable en jeu |
| Formules du Système | `02_machina/formulas.rhai` | Transpilé d'Excel ou rédigé en Rhai |
| Matrices & Catalogues | `02_machina/tables.sqlite` | SQLite relationnel en lecture seule |
| Notes Encyclopédiques | `01_wiki/**/*.md` | Markdown + YAML + `<!-- LOCKED_BY_USER -->` |
| Index Vectoriel | LanceDB (`04_index/vectors/`) | Indexation automatique asynchrone |
| Index Lexical BM25 | Tantivy (`04_index/tantivy/`) | Indexation automatique asynchrone |
| Graphe de Relations | `knowledge_graph.sqlite` | Tables `entities`, `aliases`, `relationships` |
| Fiches Personnages | `03_personae/*.persona.json` + `.md` + `.psyche.json` | Triple facette synchronisée |
| Tags & Configuration | `00_config/source_tags.yaml`, `00_config/agents/*.yaml` | Catalogue sémantique & overrides Théâtre |
| Historique & Mémoire | `04_index/archivist_history.sqlite` | Conversations, `rolling_summary`, `active_entities`, `response_time_ms` |
| Utilisateurs & RBAC | `workspaces/users.sqlite` | Profils, préférences (`active_theater_id`, `archivist_deep_mode`) et rôles |
| Traces & File HITL | `04_index/orchestrator.sqlite` | Traces `WF-01`–`WF-08` et file d'approbation MJ (`G4`) |
| Événements de Jeu | `05_plays/{id}/session_logs.jsonl` | Append-only strict avec support Rewind |

