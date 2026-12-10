use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChatMessage {
    pub role: String,
    pub content: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
}

fn default_cache_prompt() -> bool {
    true
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ModelProfile {
    pub model_name: String,
    pub base_url: String,
    pub api_key: Option<String>,
    pub max_tokens: usize,
    pub context_window: usize,
    pub temperature: f32,
    pub is_local: bool,
    #[serde(default = "default_cache_prompt")]
    pub cache_prompt: bool,
    #[serde(default)]
    pub gbnf_grammar: Option<String>,
}

impl Default for ModelProfile {
    fn default() -> Self {
        Self {
            model_name: "default-local-model".to_string(),
            base_url: "http://127.0.0.1:8080/v1".to_string(),
            api_key: None,
            max_tokens: 1024,
            context_window: 8192,
            temperature: 0.7,
            is_local: true,
            cache_prompt: true,
            gbnf_grammar: None,
        }
    }
}

/// Runtime metadata probed from a running `llama-server` instance (`/health` + `/props`).
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct LlamaServerProps {
    pub healthy: bool,
    pub model_id: Option<String>,
    pub n_ctx: Option<usize>,
    pub total_slots: Option<usize>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AgentRoutingMatrix {
    pub archivist: ModelProfile,
    pub scribe: ModelProfile,
    pub arbiter: ModelProfile,
    pub steward: ModelProfile,
    pub playwright: ModelProfile,
    pub director: ModelProfile,
    pub actor: ModelProfile,
    pub vlm: Option<ModelProfile>,
    pub embeddings: Option<ModelProfile>,
}

impl Default for AgentRoutingMatrix {
    fn default() -> Self {
        let base_local = ModelProfile::default();
        Self {
            archivist: base_local.clone(),
            scribe: base_local.clone(),
            arbiter: base_local.clone(),
            steward: base_local.clone(),
            playwright: base_local.clone(),
            director: base_local.clone(),
            actor: base_local.clone(),
            vlm: None,
            embeddings: None,
        }
    }
}

