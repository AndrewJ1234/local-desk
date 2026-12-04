//! One-line "why it moved" per held stock, written by the local Ollama model (spec 2026-11-19
//! step 8 part 2). Privacy-critical: network code. The only address is the loopback Ollama API;
//! the model gets public data only (ticker, today's % change, headline titles). Never saved.
use super::news::{self, NewsState};
use serde_json::{Value, json};
use std::collections::HashMap;
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::State;

const API: &str = "http://127.0.0.1:11434/api/generate";
const MODEL: &str = "llama3.1";
const CACHE: Duration = Duration::from_secs(15 * 60);
const TIMEOUT: Duration = Duration::from_secs(60);
const MAX_CHARS: usize = 140;
const MAX_BODY: u64 = 1 << 20;
pub const NO_REASON: &str = "No clear reason in the headlines.";
pub const START_OLLAMA: &str = "Start Ollama for summaries.";
pub const PULL_MODEL: &str = "Run \"ollama pull llama3.1\" for summaries.";

/// `run` lets one model run at a time; `cache` is ticker → (made at, titles key, line).
#[derive(Default)]
pub struct SummaryState {
    run: Mutex<()>,
    cache: Mutex<HashMap<String, (Instant, String, String)>>,
}

fn prompt_pct(pct: Option<f64>) -> String {
    pct.map_or("an unknown amount".to_string(), |p| format!("{p:+.1}%"))
}

pub fn prompt(ticker: &str, pct: Option<f64>, titles: &[&str]) -> String {
    let moved = prompt_pct(pct);
    let list: String = titles.iter().map(|t| format!("- {t}\n")).collect();
    format!(
        "Stock {ticker} moved {moved} today. Newest headlines about it:\n{list}\n\
         In one short sentence (at most 20 words), say why it moved, using only these headlines. \
         Do not invent facts. If no headline explains the move, answer exactly: {NO_REASON}\n\
         Answer with the sentence only."
    )
}

/// First real line of the answer: no preamble ending in ':', no wrapping quotes, at most `MAX_CHARS`.
pub fn clean(answer: &str) -> String {
    let line = answer
        .lines()
        .map(str::trim)
        .find(|l| !l.is_empty() && !l.ends_with(':'))
        .unwrap_or("");
    let line = line
        .trim_matches(|c| matches!(c, '"' | '\'' | '“' | '”' | '*'))
        .trim();
    if line.chars().count() <= MAX_CHARS {
        return line.to_string();
    }
    let cut: String = line.chars().take(MAX_CHARS - 1).collect();
    format!("{}…", cut.trim_end())
}

/// What the UI shows for a failed call. `status` is `None` when Ollama did not answer at all.
pub fn error_text(status: Option<u16>, body: &str) -> String {
    match status {
        None => START_OLLAMA.to_string(),
        Some(404) => PULL_MODEL.to_string(),
        Some(_) if body.contains("not found") => PULL_MODEL.to_string(),
        Some(s) => format!("Summary failed (Ollama {s})."),
    }
}

fn ask(prompt: &str) -> Result<String, String> {
    let agent: ureq::Agent = ureq::Agent::config_builder()
        .http_status_as_error(false)
        // Loopback only: never route through a proxy from the environment.
        .proxy(None)
        .max_redirects(0)
        .timeout_global(Some(TIMEOUT))
        .build()
        .into();
    let body = json!({
        "model": MODEL,
        "prompt": prompt,
        "stream": false,
        "options": { "temperature": 0.2, "num_predict": 60 },
    });
    let res = agent
        .post(API)
        .header("Content-Type", "application/json")
        .send(body.to_string())
        .map_err(|_| error_text(None, ""))?;
    let status = res.status().as_u16();
    let text = res
        .into_body()
        .into_with_config()
        .limit(MAX_BODY)
        .read_to_string()
        .map_err(|e| format!("Summary failed: {e}"))?;
    if status != 200 {
        return Err(error_text(Some(status), &text));
    }
    let v: Value = serde_json::from_str(&text).map_err(|e| format!("Summary failed: {e}"))?;
    Ok(v["response"].as_str().unwrap_or("").to_string())
}

/// One line for a held ticker; `""` when it has no headlines. Errors are UI text.
#[tauri::command(async)]
pub fn ticker_summary(
    ticker: String,
    pct: Option<f64>,
    news: State<'_, NewsState>,
    state: State<'_, SummaryState>,
) -> Result<String, String> {
    let t = news::check_ticker(&ticker).ok_or("bad ticker")?;
    let lists = news::ticker_lists(&news, std::slice::from_ref(&t))?;
    let titles: Vec<&str> = lists
        .get(&t)
        .map(|h| h.iter().map(|x| x.title.as_str()).collect())
        .unwrap_or_default();
    if titles.is_empty() {
        return Ok(String::new());
    }
    // Same titles but a new % change (e.g. the move flipped) gives a new line.
    let key = format!("{}\n{}", prompt_pct(pct), titles.join("\n"));
    let cached = |state: &SummaryState| -> Option<String> {
        let c = state.cache.lock().ok()?;
        let (at, k, line) = c.get(&t)?;
        (at.elapsed() < CACHE && *k == key).then(|| line.clone())
    };
    if let Some(line) = cached(&state) {
        return Ok(line);
    }
    // One model run at a time; a call that waited here may find its line made meanwhile.
    let _run = state.run.lock().map_err(|e| e.to_string())?;
    if let Some(line) = cached(&state) {
        return Ok(line);
    }
    let line = clean(&ask(&prompt(&t, pct, &titles))?);
    if let Ok(mut c) = state.cache.lock() {
        c.insert(t, (Instant::now(), key, line.clone()));
    }
    Ok(line)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn prompt_has_ticker_pct_titles_only() {
        let p = prompt("AAPL", Some(-2.14), &["A", "B"]);
        assert!(p.contains("AAPL"));
        assert!(p.contains("-2.1%"));
        assert!(p.contains("- A\n- B\n"));
        assert!(p.contains(NO_REASON));
        assert!(prompt("X", None, &["A"]).contains("an unknown amount"));
    }

    #[test]
    fn clean_takes_first_line_unquoted_and_short() {
        assert_eq!(clean("\n\"Shares fell.\"\nMore"), "Shares fell.");
        let long = "a".repeat(300);
        let c = clean(&long);
        assert_eq!(c.chars().count(), MAX_CHARS);
        assert!(c.ends_with('…'));
        assert_eq!(clean(""), "");
    }

    #[test]
    fn clean_drops_preamble() {
        assert_eq!(
            clean("Sure! Here is the summary:\nShares fell."),
            "Shares fell."
        );
    }

    #[test]
    fn error_text_maps_refused_and_missing() {
        assert_eq!(error_text(None, ""), START_OLLAMA);
        assert_eq!(
            error_text(Some(404), r#"{"error":"model 'llama3.1' not found"}"#),
            PULL_MODEL
        );
        assert_eq!(
            error_text(Some(500), "boom"),
            "Summary failed (Ollama 500)."
        );
    }
}
