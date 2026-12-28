use super::{field, now, Result, State, V};
use serde_json::json;

impl State {
    pub(super) fn correct_evidence(&mut self, data: &V) -> Result<()> {
        let reason = field(data, "reason")?;
        let text = field(data, "text")?;
        let attempt = self
            .attempts
            .iter_mut()
            .find(|row| data["id"] == row.id)
            .ok_or("Choose an execution attempt from the current revision")?;
        if attempt.corrections.len() >= 50 {
            return Err("Maximum 50 corrections per attempt".into());
        }
        let mut correction = json!({"at":now(),"reason":safe_text(reason),"text":safe_text(text),
            "actor":data["actor"].as_str().unwrap_or("Workspace")});
        if let Some(classification) = data["triage"].as_str() {
            if !matches!(attempt.source, super::Source::Zap | super::Source::Axe)
                || !matches!(classification, "Valid" | "False positive" | "Accepted")
            {
                return Err(
                    "Choose a triage classification for an imported ZAP or axe-core result".into(),
                );
            }
            correction["triage"] = json!(classification);
        }
        if let Some(quarantine) = data["quarantine"].as_bool() {
            correction["quarantine"] = json!(quarantine);
        }
        attempt.corrections.push(correction);
        Ok(())
    }
}

pub(crate) fn safe_text(text: &str) -> String {
    const SECRET_LABELS: &[&str] = &[
        "authorization",
        "password",
        "passwd",
        "token",
        "api_key",
        "apikey",
        "api-key",
        "cookie",
        "secret",
        "set-cookie",
    ];
    text.lines()
        .map(|line| {
            let lower = line.to_lowercase();
            if lower.contains("bearer ")
                || lower.contains("-----begin ")
                || SECRET_LABELS.iter().any(|key| {
                    lower.contains(&format!("{key}:"))
                        || lower.contains(&format!("{key}="))
                        || lower.contains(&format!("\"{key}\""))
                })
            {
                return "[redacted sensitive line]".into();
            }
            line.split_inclusive(char::is_whitespace)
                .map(|token| {
                    let value = token.trim_matches(|c: char| {
                        c.is_whitespace()
                            || matches!(c, ',' | ';' | '"' | '\'' | '<' | '>' | '(' | ')')
                    });
                    let looks_email = value
                        .split_once('@')
                        .is_some_and(|(left, right)| !left.is_empty() && right.contains('.'));
                    let secret_prefix = ["ghp_", "github_pat_", "sk_live_", "xoxb-", "eyJ"]
                        .iter()
                        .any(|prefix| value.starts_with(prefix) && value.len() > 18);
                    if looks_email || secret_prefix {
                        format!("[redacted]{}", &token[token.trim_end().len()..])
                    } else {
                        token.to_owned()
                    }
                })
                .collect::<String>()
        })
        .collect::<Vec<_>>()
        .join("\n")
}

#[test]
fn common_tokens_and_email_are_redacted() {
    assert_eq!(
        safe_text("Authorization: Bearer dummy\nContact qa@example.test\nExpected 200"),
        "[redacted sensitive line]\nContact [redacted]\nExpected 200"
    );
}
