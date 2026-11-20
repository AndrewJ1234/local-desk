# Step 8 (part 2) — One-Line AI Summary per Holding

**Date:** 2026-11-19
**Conforms to:** `2026-11-05-vision-design.md` §8.8 (markets), §6 invariants 2–4 (network calls in Rust only; public inputs only; AI runs on-device).
**Builds on:** step 8 part 1 (`2026-11-19-step8-holdings-news-design.md`): per-ticker Yahoo headlines.

## 1. Intent
The owner wants to see **why each held stock moved today** without reading every headline. Part 1 shows the headlines; part 2 adds **one short line per holding** written by a **local model** from those headlines. Owner decisions (2026-11-19): local model (B, not Grok); **one line per holding** (A); built on **Ollama's local API** (approach 1).

## 2. Goals
1. **Finance → Investing:** under each holding, one summary line above its 3 headlines, e.g. "Weak iPhone sales in China weigh on shares."
2. **Today stocks card:** the summary line takes the place of the one headline. *(Call: keeps the card one line per stock. Clicking it opens Finance → Investing, where the source headlines show.)*
3. The headlines show first. The summary fills in when it is ready. If no summary is possible, the headline stays (Today) or the line is left out (Investing).
4. The line is visibly AI text: muted, with a small `AI` mark at the start. *(Call.)*

## 3. Non-goals / anti-goals
- No Grok, no cloud AI, no new dependency, no model download from the app.
- No background runs: summaries are made only while Investing or Today is open.
- Never stored on disk. A memory cache only.
- Anti-goal: a confident reason that is not in the headlines. The prompt says to use only the given headlines and to say "No clear reason in the headlines." when none explain the move.
- No model picker or settings.

## 4. How it works
- **New module `src-tauri/src/markets/summary.rs`** (privacy-critical). It calls `http://127.0.0.1:11434/api/generate` with the existing `ureq` client. The address is fixed: loopback only, never another host.
- **Model:** fixed `llama3.1` (8B, already installed). *(Call: the 1–1.5B models make up facts too often, and `qwen3.5` is slower.)* Options: `temperature: 0.2`, `stream: false`, a short `num_predict` limit.
- **Input to the model:** the ticker, today's % change (public price data), and the newest **up to 8** headline titles for that ticker, all public. No shares, amounts, accounts or other holding detail.
- **Headlines:** reuses part 1's per-ticker feed and its 15-minute cache in `news.rs`.
- **Command:** `ticker_summary(ticker: String, pct: Option<f64>) -> Result<String, String>`. The ticker gets the same check as part 1. Granted to the main window only.
- **Output clean-up:** one line, no surrounding quotes, cut at 140 characters.
- **Cache:** in memory per ticker, keyed by the headline titles, for 15 minutes. The same headlines give the same line with no new model run.
- **One at a time:** a mutex in Rust lets one model run at a time. The UI asks for each holding in turn. Timeout: 60 s (the first run loads the model).
- **Errors (shown in place of the line, muted):**
  - Ollama not running → "Start Ollama for summaries."
  - Model missing → "Run `ollama pull llama3.1` for summaries."
  - No headlines → no line.

## 5. Privacy
- `tests/privacy_config.rs` adds `summary.rs` to the HTTP modules and pins it to `http://127.0.0.1:11434/` only. The test also fails if the file names any `https://` address or any other `http://` host.
- CLAUDE.md invariant 2 is unchanged in meaning. The call starts in Rust and stays on the Mac. The PR adds "the local Ollama model (loopback only)" to the list of scoped network uses, for clarity.

## 6. Tests
- Prompt build: it holds the ticker, the % change and the titles, and nothing else.
- Output clean-up: multi-line text, quotes and long text are cleaned into one line of at most 140 characters.
- Error mapping: connection refused → the "Start Ollama" text; Ollama's "model not found" → the pull hint.
- Privacy test as in §5.
- Hand check: real summaries for the owner's holdings with Ollama running, and the hint with Ollama stopped.

## 7. Approaches considered
1. **Ollama local API over `ureq` — picked.** No new dependency, uses models that are already installed, small code. Needs Ollama running.
2. Apple Intelligence on-device model: no Ollama, but it needs a new Swift-to-Rust bridge, and the model is smaller.
3. llama.cpp inside the app: a large dependency, a 4–5 GB download and a long build. Rejected.
