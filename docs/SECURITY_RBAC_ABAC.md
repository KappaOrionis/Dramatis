# Modèle de Sécurité RBAC & ABAC — Dramatis

> Ce document spécifie les matrices **RBAC (Role-Based Access Control)** et **ABAC (Attribute-Based Access Control)** appliquées dans **Dramatis** pour protéger les univers (`.dramatis`), les secrets du Metteur en Scène, les fiches personnages, les configurations IA et les conversations de L'Archiviste.

---

## 1. Architecture de Stockage & Étanchéité

| Portée | Base SQLite | Contenu | Isolation |
| :--- | :--- | :--- | :--- |
| **Globale Workspace** | `workspaces/.dramatis_users.sqlite` | `users`, `user_preferences`, `theater_memberships` | Partagée entre univers pour permettre le changement rapide de profil et conserver les préférences UI. |
| **Par Théâtre** | `workspaces/<Univers>.dramatis/04_index/archivist_history.sqlite` | `archivist_conversations`, `archivist_messages` | **Strictement cloisonnée par Théâtre** (*Theater Isolation* : aucune fuite d'historique d'un univers à un autre). |

---

## 2. Rôles Canoniques (`UserRole`)

| Identifiant | Libellé | Rôle Épistémique (`EpistemicFilter`) | Description |
| :--- | :--- | :--- | :--- |
| `gm` | **Maître de Jeu (MJ)** | `Role::Gm` | Accès intégral à l'univers, aux secrets `:::secret[gm_only]`, à la régie, aux paramètres IA et à la gestion des membres. |
| `co_gm` | **Co-MJ / Assistant Régie** | `Role::Gm` | Accès éditorial complet au corpus, au Wiki, aux tables VTT et à L'Archiviste sans gestion des comptes utilisateurs globaux. |
| `player` | **Joueur (PJ)** | `Role::Player` | Accès filtré par Brouillard de Guerre Tri-Dimensionnel (`AgentContextView`) ; propriétaire de ses personnages et de son historique Archiviste. |
| `observer` | **Observateur / Spectateur** | `Role::Player` | Lecture seule publique sous Brouillard de Guerre ; aucune mutation ni création autorisée. |

---

## 3. Matrice RBAC (Contrôle d'Accès par Rôle)

Légende : **CRUD** (Créer, Lire, Modifier, Supprimer), **R** (Lire), **W** (Créer/Modifier), **OWN** (Uniquement si propriétaire / assigné), **PUB** (Contenu public / filtré `EpistemicFilter`), **—** (Refusé).

| Ressource / Domaine | `gm` | `co_gm` | `player` | `observer` |
| :--- | :---: | :---: | :---: | :---: |
| **Théâtres** (Création, renommage, suppression) | CRUD | R | R *(autorisés)* | R *(publics)* |
| **Sources & Corpus (`00_sources/`)** | CRUD | CRUD | R *(PUB)* | R *(PUB)* |
| **Tags sémantiques (`source_tags.yaml`)** | CRUD | CRUD | R *(PUB)* | R *(PUB)* |
| **Réindexation corpus (`/reindex`)** | Exécuter | Exécuter | — | — |
| **Codex & Wiki (`01_wiki/`)** | CRUD | CRUD | R *(PUB)* + W *(si non verrouillé)* | R *(PUB)* |
| **Blocs secrets (`:::secret[gm_only]`)** | R / W | R / W | — *(Censuré)* | — *(Censuré)* |
| **Personnages (`03_personae/`)** | CRUD | CRUD | R *(PUB)* + W *(OWN)* | R *(PUB)* |
| **Table Virtuelle — Scènes & Jets (`WF-06`/`WF-07`)** | CRUD + Override | CRUD | Actions PJ (`OWN`) | R *(PUB)* |
| **L'Archiviste IA (`WF-01`)** | R / Exécuter *(toutes sources)* | R / Exécuter *(toutes sources)* | R / Exécuter *(PUB uniquement)* | R *(historique public)* |
| **Historique Archiviste (`archivist_history.sqlite`)** | CRUD *(tous ou OWN)* | CRUD *(OWN)* | CRUD *(OWN)* | R *(OWN)* |
| **Paramètres IA (`Providers`, `Presets`, `Workflows`, `HITL G4`)** | CRUD | R | — | — |
| **Utilisateurs & Membres (`users`, `memberships`)** | CRUD | R | — | — |
| **Préférences personnelles (`user_preferences`)** | CRUD *(OWN)* | CRUD *(OWN)* | CRUD *(OWN)* | CRUD *(OWN)* |

---

## 4. Matrice ABAC (Contrôle d'Accès par Attributs)

Les décisions RBAC sont affinées dynamiquement à l'exécution via les attributs du **Sujet**, de la **Ressource**, de l'**Action** et de l'**Environnement** :

| Règle ABAC | Attributs Sujet | Attributs Ressource | Attributs Environnement | Décision & Application Code |
| :--- | :--- | :--- | :--- | :--- |
| **ABAC-01 : Étanchéité des Secrets MJ** | `theater_role != gm && theater_role != co_gm` | `visibility == "gm_only"` ou bloc `:::secret` ou tag `gm_only` | — | **DENY / REDACT** via `EpistemicFilter::sanitize_markdown` et `source_allowed_by_tags` (`wf01_archivist.rs`). |
| **ABAC-02 : Secrets ciblés par PJ** | `user_id` / `owned_persona_ids` | `:::secret[persona:<id>]` | `session_active == true` | **ALLOW** si `persona_id ∈ owned_persona_ids` ou rôle `gm` ; sinon **REDACT**. |
| **ABAC-03 : Brouillard Tri-Dimensionnel (Scène)** | `owned_persona_ids`, `current_zone`, `active_plane` | `event.zone_id`, `event.plane` (`physical` / `astral` / `matrix`) | `active_scene` | **ALLOW** uniquement si `zone ∈ visible_zones` ET `event.plane == active_plane` (`AgentContextView`). |
| **ABAC-04 : Propriété Historique & Notes** | `user_id` | `conversation.user_id` | — | Un `player` ne peut lire, renommer ou supprimer que ses propres conversations (`conversation.user_id == subject.user_id`). |
| **ABAC-05 : Verrou Utilisateur Markdown** | `role` / `agent_id` | `<!-- LOCKED_BY_USER -->` dans `01_wiki/` | — | **DENY** toute réécriture automatique agent (`NonDestructiveWikiPatcher` / Gate G2). |
| **ABAC-06 : Garde-fou Souveraineté Réseau** | — | `model.is_local()` | `theater.privacy_mode == "strict_local"` | **DENY** (`PrivacyViolation`) si un agent tente d'appeler Gemini / OpenRouter en mode `strict_local`. |

---

## 5. Résolution Combinée (`evaluate_rbac_abac`)

```text
1. Vérifier le rôle effectif de l'utilisateur sur le Théâtre :
   role = theater_memberships[(user_id, theater_id)] ?? user.default_role
2. Appliquer la règle RBAC (role, resource, action) :
   Si refusé -> DENY
3. Appliquer les garde-fous ABAC :
   - Si (is_gm_only == true) et (role ∉ {gm, co_gm}) -> DENY
   - Si (resource ∈ {archivist_conversation, user_preferences}) et (!is_owner) et (role != gm) -> DENY
   - Filtrer le contenu retourné via EpistemicFilter(role.to_epistemic_role())
4. Autoriser l'opération -> ALLOW
```
