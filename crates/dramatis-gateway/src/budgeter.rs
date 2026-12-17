use crate::types::ChatMessage;
use tiktoken_rs::cl100k_base;

pub struct ContextBudgeter {
    pub max_context_tokens: usize,
    pub reserved_response_tokens: usize,
}

impl ContextBudgeter {
    pub fn new(max_context_tokens: usize, reserved_response_tokens: usize) -> Self {
        Self {
            max_context_tokens,
            reserved_response_tokens,
        }
    }

    pub fn count_tokens(&self, text: &str) -> usize {
        let bpe = cl100k_base().expect("Failed to initialize tokenizer");
        bpe.encode_with_special_tokens(text).len()
    }

    pub fn count_messages_tokens(&self, messages: &[ChatMessage]) -> usize {
        messages
            .iter()
            .map(|m| self.count_tokens(&m.content) + 4)
            .sum()
    }

    pub fn available_prompt_tokens(&self) -> usize {
        self.max_context_tokens
            .saturating_sub(self.reserved_response_tokens)
    }

    pub fn prune_messages(&self, messages: &[ChatMessage]) -> Vec<ChatMessage> {
        if messages.is_empty() {
            return Vec::new();
        }
        let available = self.available_prompt_tokens();

        // Always preserve a leading system message if present.
        let (system_msg, rest) = if messages[0].role == "system" {
            (Some(&messages[0]), &messages[1..])
        } else {
            (None, messages)
        };

        let mut system_cost = 0usize;
        let kept_system = system_msg.map(|sys| {
            let cost = self.count_tokens(&sys.content) + 4;
            let sys_budget = (available * 3 / 4).max(256);
            if cost <= sys_budget {
                system_cost = cost;
                sys.clone()
            } else {
                let mut cloned = sys.clone();
                let max_chars = (sys_budget * 3).max(500);
                cloned.content = cloned.content.chars().take(max_chars).collect();
                system_cost = self.count_tokens(&cloned.content) + 4;
                cloned
            }
        });

        let remaining = available.saturating_sub(system_cost);
        let mut total = 0usize;
        let mut kept_tail: Vec<ChatMessage> = Vec::new();

        for msg in rest.iter().rev() {
            let cost = self.count_tokens(&msg.content) + 4;
            if total + cost <= remaining {
                total += cost;
                kept_tail.push(msg.clone());
            } else {
                if kept_tail.is_empty() {
                    // Never drop the final user turn: truncate its content to fit the budget
                    // so downstream OpenAI/llama.cpp Jinja templates never receive `messages: []`.
                    let mut trimmed = msg.clone();
                    let char_budget = (remaining.saturating_sub(16) * 3).max(1000);
                    if trimmed.content.chars().count() > char_budget {
                        let truncated: String = trimmed.content.chars().take(char_budget).collect();
                        trimmed.content = format!(
                            "{}\n...[tronqué pour respecter la fenêtre de contexte]",
                            truncated
                        );
                    }
                    kept_tail.push(trimmed);
                }
                break;
            }
        }

        kept_tail.reverse();
        let mut result = Vec::with_capacity(kept_tail.len() + usize::from(kept_system.is_some()));
        if let Some(sys) = kept_system {
            result.push(sys);
        }
        result.extend(kept_tail);
        result
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_prune_messages_never_returns_empty_on_oversized_user_prompt() {
        let budgeter = ContextBudgeter::new(8192, 4096);
        let huge_context =
            "Regle de combat avancee et utilisation d'atouts tactiques.\n".repeat(450);
        let messages = vec![
            ChatMessage {
                role: "system".to_string(),
                content: "Tu es l'Archiviste.".to_string(),
                name: None,
            },
            ChatMessage {
                role: "user".to_string(),
                content: huge_context,
                name: None,
            },
        ];

        let pruned = budgeter.prune_messages(&messages);
        assert_eq!(pruned.len(), 2);
        assert_eq!(pruned[0].role, "system");
        assert_eq!(pruned[1].role, "user");
        assert!(pruned[1]
            .content
            .contains("tronqué pour respecter la fenêtre de contexte"));
    }
}
