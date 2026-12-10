# ADR-0001 : Remplacer LM Studio par `llama.cpp` (`llama-server`), Presets bi-profil et reconstruction propre du RAG

## Statut

Accepted

## Contexte

Dramatis s'appuyait initialement sur **LM Studio** (`provider: "local_lmstudio"`, `http://127.0.0.1:1234/v1`) comme serveur d'inférence locale par défaut. L'audit technique de l'application a mis en évidence quatre limites majeures :

1. **Dépendance à une GUI Electron (`LM Studio`)** sans contrôle bas niveau sur la quantisation du KV cache, le prompt caching par slot ou l'exécution headless.
2. **Décodage contraint incomplet** : `StructuredOutputMode::Gbnf` existait dans la configuration mais n'était pas transmis à l'API d'inférence locale dans `SouffleurClient`.
3. **RAG hybride partiel et fragmentation Tantivy** :
   - Le stockage vectoriel (`vectors/embeddings.json`) était vide et réécrit en entier en JSON texte à chaque chunk ; `wf01_archivist.rs` et `dramatis-server` passaient `None` pour les embeddings.
   - `TantivySearchEngine` ouvrait un `IndexWriter` et exécutait `commit()` pour chaque section de document, générant plusieurs milliers de fichiers de segments sur Windows.
4. **Dérive des configurations YAML** : les fichiers `00_config/agents/*.yaml` mélangeaient des identifiants LM Studio codés en dur (`mistral-small-3.2-24b-instruct-2506`) et des `base_url` / `api_key` résiduels.

## Critères de Décision (Decision Drivers)

- **Maîtrise & performance maximale en local** : Flash Attention (`-fa`), KV cache quantisé (`-ctk q8_0 -ctv q8_0`), prompt caching par slot (`cache_prompt: true`), et calibration automatique de la fenêtre mémoire depuis `/props`.
- **Décodage contraint `LLM-04` (0 % erreur JSON)** : support natif des grammaires **GBNF** et du **JSON Schema** au niveau du sampler.
- **Exploitation bi-profil explicite (Local Minimal / Premium Hybride)** : pouvoir basculer un Théâtre en un clic entre une pile 100 % locale (`strict_local`) et une pile hybride utilisant les meilleurs modèles en ligne (Gemini / OpenRouter) avec fallback automatique vers `llama.cpp`, tout en rendant les **presets visibles et éditables en Mode Expert** dans les Paramètres de Dramatis.
- **Sobriété mémoire** : `dramatis-server` reste un binaire Rust pur et léger (~30 Mo RAM à vide) ; les processus `llama-server` sont externes.
- **Reconstruction propre** : suppression totale de `local_lmstudio` et reconstruction de `04_index/` sans toucher à `00_sources/`, `01_wiki/` ni `03_personae/`.

## Options Considérées

### Option 1 : `llama.cpp` (`llama-server` externe, Chat `:8080` + Embeddings `:8081`) — *Retenue*
- **Avantages** : contrôle total de la VRAM et des slots KV, prompt caching (`cache_prompt: true`), support natif GBNF + `json_schema`, endpoints `/health` et `/props`, séparation propre d'un serveur d'embeddings dédié (`:8081`, ex. `bge-m3`), aucune dépendance GUI ni alourdissement du binaire Rust.
- **Inconvénients** : nécessite le binaire `llama-server` et des fichiers `.gguf` (mitigé par le script `run/start_llamacpp.ps1` et le générateur de commande en Mode Expert).

### Option 2 : Ollama
- **Avantages** : gestion simplifiée des modèles et démon Windows natif.
- **Inconvénients** : pas de support natif des grammaires GBNF brutes sur `/v1/chat/completions` et contrôle moins fin des slots KV et du prompt caching.

### Option 3 : `llama-cpp-2` embarqué dans `dramatis-server`
- **Avantages** : binaire unique.
- **Inconvénients** : alourdit fortement le build Rust (C++/CUDA/Vulkan) et contrevient à la sobriété mémoire du serveur Rust.

### Option 4 : Conserver LM Studio
- **Inconvénients** : GUI lourde, non scriptable de manière homogène, et ne répond pas au besoin de maîtrise bas niveau.

## Décision

Nous adoptons **`llama.cpp` (`llama-server`)** comme moteur d'inférence locale de référence dans Dramatis (`provider: "llamacpp"` sur `http://127.0.0.1:8080/v1` pour le chat et `llamacpp_embeddings` sur `http://127.0.0.1:8081/v1` pour les vecteurs RAG), structuré autour :

1. **D'une configuration globale propre (`workspaces/.dramatis_providers.yaml`)** :
   - `llamacpp` (`http://127.0.0.1:8080/v1`)
   - `llamacpp_embeddings` (`http://127.0.0.1:8081/v1`, `bge-m3`, activable)
   - `gemini` et `openrouter` (pour le profil Premium Hybride)
   - Les fichiers `00_config/agents/*.yaml` n'embarquent plus de `base_url` ou `api_key` redondants lorsqu'ils utilisent un fournisseur global.
2. **D'un catalogue de Presets éditables (`workspaces/.dramatis_presets.yaml`)** :
   - **`local_minimal`** (`strict_local`) : 7 agents sur `llamacpp`, `gbnf`/`json_schema`, zéro trafic Cloud.
   - **`premium_hybrid`** (`hybrid`) : routage optimisé vers Gemini / OpenRouter avec `arbiter`/`steward` en local déterministe et fallback automatique `llamacpp` (`LLM-05`), plus embeddings locaux.
   - Visibles dans **Paramètres → 0. Fournisseurs & Presets** avec un **Mode Expert** permettant d'éditer les 7 agents, les flags `llama.cpp` (`ctx_size`, `kv_cache_type`, `flash_attn`, `n_gpu_layers`, `parallel_slots`, `cache_prompt`), de copier la commande `llama-server` générée et d'appliquer un preset à un Théâtre en un clic.
3. **D'un pipeline RAG reconstruit (`04_index/`)** :
   - **Tantivy en batch commit** (`index_documents_batch`) réduisant drastiquement le nombre de segments sur disque.
   - **Vecteurs en SQLite binaire (`04_index/vectors.sqlite`)** stockant les embeddings `f32` produits par `llama-server --embedding`, avec dégradation gracieuse en BM25 + Graphe si le serveur d'embeddings est éteint.
   - **Endpoint `POST /api/theaters/{id}/reindex`** permettant de reconstruire l'index complet à la demande sans toucher aux données sources.

## Conséquences

### Positives
- Suppression complète des références `local_lmstudio`, du port `1234` et des faux identifiants de modèles codés en dur.
- Latence locale réduite (`cache_prompt: true`), tolérance 0 aux erreurs JSON (`GBNF` / `json_schema`) et vrai RAG sémantique local.
- Séparation claire entre secrets (`.dramatis_providers.yaml`) et presets partageables (`.dramatis_presets.yaml`).

### Négatives & Risques
- L'utilisateur doit disposer du binaire `llama-server` (CUDA/Vulkan/CPU) pour l'inférence locale ; le script `run/start_llamacpp.ps1` et l'assistant de commande en Mode Expert réduisent cette friction.
- Si `llamacpp_embeddings` est éteint lors d'une recherche ou ingestion, le système bascule automatiquement en recherche lexicale Tantivy + Graphe sans bloquer l'utilisateur.
