use reqwest::Client;
use serde_json::{json, Value};
use thiserror::Error;

use crate::budgeter::ContextBudgeter;
use crate::types::{ChatMessage, LlamaServerProps, ModelProfile};

#[derive(Error, Debug)]
pub enum GatewayError {
    #[error("Network error: {0}")]
    Network(#[from] reqwest::Error),
    #[error("Serialization error: {0}")]
    Serialization(#[from] serde_json::Error),
    #[error("Local privacy violation: cannot make external call under strict local mode")]
    PrivacyViolation,
    #[error("Schema validation failed: missing required field '{0}'")]
    SchemaValidation(String),
    #[error("API error ({status}): {body}")]
    Api { status: u16, body: String },
}

pub struct SouffleurClient {
    client: Client,
    strict_local: bool,
}

impl SouffleurClient {
    pub fn new(strict_local: bool) -> Self {
        Self {
            client: Client::builder()
                .timeout(std::time::Duration::from_secs(120))
                .build()
                .unwrap_or_default(),
            strict_local,
        }
    }

    pub async fn complete_chat(
        &self,
        profile: &ModelProfile,
        messages: &[ChatMessage],
        json_schema: Option<Value>,
    ) -> Result<String, GatewayError> {
        if self.strict_local && !profile.is_local {
            return Err(GatewayError::PrivacyViolation);
        }

        let budgeter = ContextBudgeter::new(profile.context_window, profile.max_tokens);
        let pruned_messages = budgeter.prune_messages(messages);

        let url = format!(
            "{}/chat/completions",
            profile.base_url.trim_end_matches('/')
        );

        let mut body =
            Self::build_chat_request_body(profile, &pruned_messages, json_schema.as_ref());
        let disable_thinking = pruned_messages
            .iter()
            .any(|m| m.content.trim_start().starts_with("/no_think"));

        let mut res_json = self.send_chat_request(&url, profile, &body).await?;
        let mut content = Self::strip_think_tags(
            res_json["choices"][0]["message"]["content"]
                .as_str()
                .unwrap_or(""),
        );

        if content.trim().is_empty() && profile.is_local && !disable_thinking {
            // Thinking models can exhaust max_tokens inside reasoning_content before emitting
            // content; retry once with thinking disabled so the user gets a clean final answer.
            body["chat_template_kwargs"] = json!({ "enable_thinking": false });
            if let Ok(retry_json) = self.send_chat_request(&url, profile, &body).await {
                res_json = retry_json;
                content = Self::strip_think_tags(
                    res_json["choices"][0]["message"]["content"]
                        .as_str()
                        .unwrap_or(""),
                );
            }
        }

        if content.trim().is_empty() {
            if let Some(reasoning) = res_json["choices"][0]["message"]["reasoning_content"].as_str()
            {
                let trimmed = reasoning.trim();
                if !trimmed.is_empty()
                    && !trimmed.starts_with("Thinking Process:")
                    && !trimmed.starts_with("<think>")
                {
                    content = Self::strip_think_tags(trimmed);
                }
            }
        }

        if let Some(schema) = &json_schema {
            Self::validate_json_against_schema(&content, schema)?;
        }

        Ok(content)
    }

    async fn send_chat_request(
        &self,
        url: &str,
        profile: &ModelProfile,
        body: &Value,
    ) -> Result<Value, GatewayError> {
        let mut req = self.client.post(url).json(body);
        if let Some(key) = &profile.api_key {
            if !key.trim().is_empty() {
                req = req.header("Authorization", format!("Bearer {}", key.trim()));
            }
        }
        if profile
            .base_url
            .to_ascii_lowercase()
            .contains("openrouter.ai")
        {
            req = req
                .header("HTTP-Referer", "http://127.0.0.1:4780")
                .header("X-Title", "Dramatis Agentic RPG Harness");
        }

        let res = req.send().await?;
        let status = res.status();
        if !status.is_success() {
            let err_body = res.text().await.unwrap_or_default();
            return Err(GatewayError::Api {
                status: status.as_u16(),
                body: err_body,
            });
        }

        Ok(res.json().await?)
    }

    pub(crate) fn strip_think_tags(raw: &str) -> String {
        let mut out = raw.to_string();
        while let Some(start) = out.find("<think>") {
            if let Some(rel_end) = out[start..].find("</think>") {
                let end = start + rel_end + "</think>".len();
                out.replace_range(start..end, "");
            } else {
                out.truncate(start);
                break;
            }
        }
        out.trim().to_string()
    }

    /// Computes dense vector embeddings via an OpenAI-compatible `/embeddings` endpoint
    /// (such as `llama-server --embedding`). Enforces `strict_local` when active.
    pub async fn embed(
        &self,
        base_url: &str,
        model: &str,
        inputs: &[String],
    ) -> Result<Vec<Vec<f32>>, GatewayError> {
        if inputs.is_empty() {
            return Ok(Vec::new());
        }
        let lower_url = base_url.to_ascii_lowercase();
        let is_local_url = lower_url.contains("127.0.0.1") || lower_url.contains("localhost");
        if self.strict_local && !is_local_url {
            return Err(GatewayError::PrivacyViolation);
        }

        let url = format!("{}/embeddings", base_url.trim_end_matches('/'));
        let body = json!({
            "model": model,
            "input": inputs
        });
        let res = self
            .client
            .post(&url)
            .timeout(std::time::Duration::from_secs(20))
            .json(&body)
            .send()
            .await?;
        let status = res.status();
        if !status.is_success() {
            let err_body = res.text().await.unwrap_or_default();
            return Err(GatewayError::Api {
                status: status.as_u16(),
                body: err_body,
            });
        }
        let res_json: Value = res.json().await?;
        let mut indexed: Vec<(usize, Vec<f32>)> = Vec::new();
        if let Some(arr) = res_json["data"].as_array() {
            for (pos, item) in arr.iter().enumerate() {
                let idx = item["index"].as_u64().map(|u| u as usize).unwrap_or(pos);
                let vec: Vec<f32> = item["embedding"]
                    .as_array()
                    .map(|nums| {
                        nums.iter()
                            .filter_map(|n| n.as_f64().map(|f| f as f32))
                            .collect()
                    })
                    .unwrap_or_default();
                indexed.push((idx, vec));
            }
        }
        indexed.sort_by_key(|(idx, _)| *idx);
        Ok(indexed.into_iter().map(|(_, v)| v).collect())
    }

    /// Probes a running `llama-server` instance (`/health` and `/props`) to discover
    /// model alias, real `n_ctx`, and slot count without failing on errors.
    pub async fn probe_llamacpp_props(&self, base_url: &str) -> LlamaServerProps {
        let mut props = LlamaServerProps::default();
        let trimmed = base_url.trim().trim_end_matches('/');
        let origin = trimmed.strip_suffix("/v1").unwrap_or(trimmed);
        if origin.is_empty() {
            return props;
        }

        let probe_client = match Client::builder()
            .timeout(std::time::Duration::from_millis(1800))
            .build()
        {
            Ok(c) => c,
            Err(_) => return props,
        };

        if let Ok(health_res) = probe_client.get(format!("{}/health", origin)).send().await {
            props.healthy = health_res.status().is_success();
        }

        if let Ok(props_res) = probe_client.get(format!("{}/props", origin)).send().await {
            if props_res.status().is_success() {
                if let Ok(v) = props_res.json::<Value>().await {
                    props.n_ctx = v["default_generation_settings"]["n_ctx"]
                        .as_u64()
                        .map(|n| n as usize);
                    props.total_slots = v["total_slots"].as_u64().map(|n| n as usize);
                    let raw_model = v["model_alias"]
                        .as_str()
                        .or_else(|| v["model_path"].as_str())
                        .map(str::trim)
                        .filter(|s| !s.is_empty());
                    if let Some(m) = raw_model {
                        let name = std::path::Path::new(m)
                            .file_name()
                            .and_then(|s| s.to_str())
                            .unwrap_or(m);
                        props.model_id = Some(name.to_string());
                    }
                    props.healthy = true;
                }
            }
        }

        props
    }

    /// Executes a chat completion with automatic fallback to a secondary local profile (`LLM-05`)
    pub async fn complete_with_fallback(
        &self,
        primary: &ModelProfile,
        fallback_local: &ModelProfile,
        messages: &[ChatMessage],
        json_schema: Option<Value>,
    ) -> Result<String, GatewayError> {
        match self
            .complete_chat(primary, messages, json_schema.clone())
            .await
        {
            Ok(resp) => Ok(resp),
            Err(GatewayError::PrivacyViolation) => {
                // If strict_local blocked primary cloud profile, immediately use local fallback
                self.complete_chat(fallback_local, messages, json_schema)
                    .await
            }
            Err(_) => {
                // Network or API failure on primary -> fallback to local model
                self.complete_chat(fallback_local, messages, json_schema)
                    .await
            }
        }
    }

    /// Builds the OpenAI-compatible request payload, translating `/no_think` into
    /// `chat_template_kwargs.enable_thinking = false` for local `llama-server` models (e.g., Qwen3 / Qwen3.5).
    pub(crate) fn build_chat_request_body(
        profile: &ModelProfile,
        messages: &[ChatMessage],
        json_schema: Option<&Value>,
    ) -> Value {
        let mut body = json!({
            "model": profile.model_name,
            "messages": messages,
            "max_tokens": profile.max_tokens,
            "temperature": profile.temperature,
            "stream": false
        });

        if profile.is_local && profile.cache_prompt {
            body["cache_prompt"] = json!(true);
        }

        let disable_thinking = messages
            .iter()
            .any(|m| m.content.trim_start().starts_with("/no_think"));
        if profile.is_local && disable_thinking {
            body["chat_template_kwargs"] = json!({ "enable_thinking": false });
        }

        if let Some(grammar) = profile
            .gbnf_grammar
            .as_deref()
            .map(str::trim)
            .filter(|g| !g.is_empty())
        {
            if profile.is_local {
                body["grammar"] = json!(grammar);
            }
        } else if let Some(schema) = json_schema {
            if profile.is_local {
                body["response_format"] = json!({
                    "type": "json_schema",
                    "json_schema": {
                        "name": "dramatis_output",
                        "strict": true,
                        "schema": schema
                    }
                });
            } else {
                body["response_format"] = json!({
                    "type": "json_object"
                });
            }
        }

        body
    }

    /// Validates that a JSON string is valid JSON and contains all `required` top-level keys from the schema (`LLM-04`)
    pub fn validate_json_against_schema(
        raw_json: &str,
        schema: &Value,
    ) -> Result<Value, GatewayError> {
        let parsed: Value = serde_json::from_str(raw_json)?;
        if let Some(required_arr) = schema.get("required").and_then(|r| r.as_array()) {
            for req_key in required_arr {
                if let Some(k) = req_key.as_str() {
                    if parsed.get(k).is_none() {
                        return Err(GatewayError::SchemaValidation(k.to_string()));
                    }
                }
            }
        }
        Ok(parsed)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_json_schema_validation_enforces_required_fields() {
        let schema = json!({
            "type": "object",
            "required": ["verdict", "citations"]
        });

        let valid_payload = r#"{"verdict": "Aura de niveau 5", "citations": ["Ars.pdf, p. 42"]}"#;
        assert!(SouffleurClient::validate_json_against_schema(valid_payload, &schema).is_ok());

        let invalid_payload = r#"{"verdict": "Aura de niveau 5"}"#;
        let err = SouffleurClient::validate_json_against_schema(invalid_payload, &schema);
        assert!(err.is_err());
    }

    #[tokio::test]
    async fn test_strict_local_blocks_cloud_profile() {
        let client = SouffleurClient::new(true);
        let cloud_profile = ModelProfile {
            model_name: "gpt-4o".to_string(),
            base_url: "https://api.openai.com/v1".to_string(),
            api_key: Some("sk-test".to_string()),
            max_tokens: 512,
            context_window: 8192,
            temperature: 0.2,
            is_local: false,
            cache_prompt: false,
            gbnf_grammar: None,
        };

        let res = client.complete_chat(&cloud_profile, &[], None).await;
        assert!(matches!(res, Err(GatewayError::PrivacyViolation)));
    }

    #[tokio::test]
    async fn test_strict_local_blocks_cloud_embed() {
        let client = SouffleurClient::new(true);
        let inputs = vec!["hello".to_string()];
        let res = client
            .embed(
                "https://api.openai.com/v1",
                "text-embedding-3-small",
                &inputs,
            )
            .await;
        assert!(matches!(res, Err(GatewayError::PrivacyViolation)));
    }

    #[test]
    fn test_local_no_think_sets_chat_template_kwargs() {
        let local_profile = ModelProfile {
            model_name: "Qwen3.5-9B-Q4_K_M.gguf".to_string(),
            base_url: "http://127.0.0.1:8080/v1".to_string(),
            api_key: None,
            max_tokens: 512,
            context_window: 8192,
            temperature: 0.2,
            is_local: true,
            cache_prompt: true,
            gbnf_grammar: None,
        };

        let fast_msgs = vec![ChatMessage {
            role: "system".to_string(),
            content: "/no_think Tu es l'Archiviste.".to_string(),
            name: None,
        }];
        let fast_body = SouffleurClient::build_chat_request_body(&local_profile, &fast_msgs, None);
        assert_eq!(
            fast_body["chat_template_kwargs"]["enable_thinking"],
            json!(false)
        );

        let deep_msgs = vec![ChatMessage {
            role: "system".to_string(),
            content: "Tu es l'Archiviste.".to_string(),
            name: None,
        }];
        let deep_body = SouffleurClient::build_chat_request_body(&local_profile, &deep_msgs, None);
        assert!(deep_body.get("chat_template_kwargs").is_none());
    }

    #[test]
    fn test_strip_think_tags_removes_inline_reasoning() {
        let with_think = "<think>\nThinking Process: step 1\n</think>\n\nIl existe 11 archétypes.";
        assert_eq!(
            SouffleurClient::strip_think_tags(with_think),
            "Il existe 11 archétypes."
        );

        let unclosed_think = "<think>Thinking Process: truncated";
        assert_eq!(SouffleurClient::strip_think_tags(unclosed_think), "");
    }
}
