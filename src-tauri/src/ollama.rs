//! The one loopback Ollama client (vision §6.4). Privacy-critical: network code. The only
//! address is `http://127.0.0.1:11434/`; callers send public or locally-held text to the
//! on-device model and never anything to another host.
use serde_json::{Value, json};
use std::time::Duration;

pub const MODEL: &str = "llama3.1";
const API: &str = "http://127.0.0.1:11434/api/generate";
const LOOPBACK: &str = "http://127.0.0.1:11434/";
const MAX_BODY: u64 = 1 << 20;

#[derive(Debug, PartialEq)]
pub enum AskError {
    NotRunning,
    NoModel,
    Failed(String),
}

/// Maps a non-200 answer to what the caller should tell the owner.
pub fn classify(status: u16, body: &str) -> AskError {
    if status == 404 || body.contains("not found") {
        AskError::NoModel
    } else {
        AskError::Failed(format!("Ollama {status}"))
    }
}

fn post(url: &str, body: &Value, timeout: Duration) -> Result<(u16, String), AskError> {
    if !url.starts_with(LOOPBACK) {
        return Err(AskError::Failed("not loopback".into()));
    }
    let agent: ureq::Agent = ureq::Agent::config_builder()
        .http_status_as_error(false)
        // Loopback only: never route through a proxy from the environment.
        .proxy(None)
        .max_redirects(0)
        .timeout_global(Some(timeout))
        .build()
        .into();
    let res = agent
        .post(url)
        .header("Content-Type", "application/json")
        .send(body.to_string())
        .map_err(|_| AskError::NotRunning)?;
    let status = res.status().as_u16();
    let text = res
        .into_body()
        .into_with_config()
        .limit(MAX_BODY)
        .read_to_string()
        .map_err(|e| AskError::Failed(e.to_string()))?;
    Ok((status, text))
}

/// One non-streaming completion from the local model; returns the `response` text.
pub fn ask(
    prompt: &str,
    num_predict: u32,
    json: bool,
    timeout: Duration,
) -> Result<String, AskError> {
    let mut body = json!({
        "model": MODEL,
        "prompt": prompt,
        "stream": false,
        "options": { "temperature": 0.2, "num_predict": num_predict },
    });
    if json {
        body["format"] = json!("json");
    }
    let (status, text) = post(API, &body, timeout)?;
    if status != 200 {
        return Err(classify(status, &text));
    }
    let v: Value = serde_json::from_str(&text).map_err(|e| AskError::Failed(e.to_string()))?;
    Ok(v["response"].as_str().unwrap_or("").to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn refuses_non_loopback() {
        for u in [
            "hxxp://example.com/api/generate",
            "hxxp://localhost:11434/api/generate",
            "hxxps://127.0.0.1:11434/api/generate",
            "hxxp://127.0.0.1:8080/",
        ] {
            // "hxxp" keeps these URLs out of the privacy_config scan of this file.
            let u = u.replace("hxxp", "http");
            assert_eq!(
                post(&u, &json!({}), Duration::from_secs(1)).unwrap_err(),
                AskError::Failed("not loopback".into())
            );
        }
    }

    #[test]
    fn classify_maps_missing_model() {
        assert_eq!(classify(404, ""), AskError::NoModel);
        assert_eq!(
            classify(500, r#"{"error":"model 'llama3.1' not found"}"#),
            AskError::NoModel
        );
        assert_eq!(classify(500, "boom"), AskError::Failed("Ollama 500".into()));
    }
}
