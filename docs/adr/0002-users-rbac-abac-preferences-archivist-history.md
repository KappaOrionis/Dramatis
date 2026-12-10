# ADR-0002 : Gestion des Utilisateurs (RBAC/ABAC), Préférences Persistées et Historique Multi-Tours de L'Archiviste

## Statut

Accepted

## Contexte

Jusqu'à présent, Dramatis fonctionnait avec un badge utilisateur statique (« Maître de Jeu »), des réglages UI dispersés en mémoire locale navigateur, et une fenêtre **L'Archiviste** sans persistance d'historique ni mémoire conversationnelle multi-tours. De plus, la séparation entre les accès Maître de Jeu (`gm`) et Joueur (`player`) n'était pas formalisée par des matrices **RBAC** et **ABAC** adossées à une gestion d'utilisateurs persistée.

## Décision

1. **Stockage Utilisateurs & Préférences (`workspaces/.dramatis_users.sqlite`)** :
   - Module `dramatis_core::users` (`UserStore`, `UserProfile`, `UserRole`, `UserPreferences`, `TheaterMembership`, `evaluate_rbac_abac`).
   - Changement rapide de profil sans friction locale, avec profil `default_gm` créé automatiquement.
   - Rôles par univers (`theater_memberships`) permettant à un utilisateur d'être `gm` sur un Théâtre et `player` ou `observer` sur un autre, pilotant directement `EpistemicFilter` (`Role::Gm` vs `Role::Player`).
2. **Documentation formelle RBAC & ABAC** :
   - Création de [SECURITY_RBAC_ABAC.md](file:///c:/Users/janvi/LocalRepository/Dramatis/docs/SECURITY_RBAC_ABAC.md) spécifiant les 4 rôles (`gm`, `co_gm`, `player`, `observer`), les permissions par ressource et les 6 règles ABAC.
3. **Historique par Théâtre (`04_index/archivist_history.sqlite`)** :
   - Module `dramatis_rag::history` (`ArchivistHistoryStore`) respectant l'étanchéité stricte entre Théâtres.
   - Gestion des conversations (création, renommage, épinglage, suppression, export en note Wiki `01_wiki/lore/`).
4. **Mémoire Multi-Tours dans `WF-01`** :
   - `ArchivistInput.conversation_history` injecte les *N* derniers échanges (configurable par les préférences utilisateur) dans `SouffleurClient::complete_chat` pour supporter les questions de suivi.

## Conséquences

- **Positives** : séparation claire globale (`users` + `preferences`) vs par univers (`archivist_history.sqlite`), application effective du Brouillard de Guerre selon l'utilisateur actif, continuité des recherches de L'Archiviste et sauvegarde fiable des préférences.
- **Négatives** : le mode « profil rapide sans mot de passe » suppose un usage de confiance en local ; un verrou PIN/authentification pourra être ajouté ultérieurement si le serveur est exposé sur réseau public.
