# Holding Summaries Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One local-AI line per held stock (why it moved), in Finance → Investing and the Today stocks card.

**Architecture:** New Rust module `markets/summary.rs` asks local Ollama (`http://127.0.0.1:11434/api/generate`, model `llama3.1`) for one line from the ticker's newest headlines (reused from `news.rs`' 15-min cache). A React hook asks per ticker, one after another; views show the line when ready.

**Tech Stack:** Rust (ureq 3, serde_json), Tauri 2 commands, React/TS, vitest.

**Spec:** `docs/superpowers/specs/2026-11-19-step8-holding-summaries-design.md`

## Global Constraints
- Address: exactly `http://127.0.0.1:11434/api/generate`. No other host, no `https://` in `summary.rs`.
- Model: `llama3.1`; options `temperature: 0.2`, `num_predict: 60`; `stream: false`.
- Input: ticker, today's % change, ≤ 8 headline titles. Nothing else.
- Output: one line, no wrapping quotes, ≤ 140 chars.
- Cache: memory only, per ticker, keyed by titles, 15 min. One model run at a time (mutex). Timeout 60 s.
- Copy: `Start Ollama for summaries.` / `Run "ollama pull llama3.1" for summaries.` / fallback `No clear reason in the headlines.` (prompt).
- No new dependency. Never written to disk.

## Review Focus
- Ollama running but model loading slowly (first call ~10–30 s): must not block other commands → command is `async` (own thread); mutex only serialises model runs.
- Two views open the same ticker at once: second call waits on the mutex, then hits the cache (no second model run).
- Model answers with several lines, a preamble ("Sure! Here's…") or quotes → clean-up keeps the first non-empty line, strips quotes.
- Ticker with no headlines → `Ok("")`; UI shows no line (Investing) / keeps the headline (Today).
- Holdings list changes while summaries run → hook ignores replies for a stale ticker set.

---

### Task 1: news.rs keeps 8 headlines per ticker and shares them

**Files:** Modify `src-tauri/src/markets/news.rs`

**Interfaces — Produces:** `pub fn ticker_lists(state: &NewsState, tickers: &[String]) -> Result<HashMap<String, Vec<Headline>>, String>` (checked tickers, up to `PER_SUMMARY = 8` each, cached). `ticker_news` = `ticker_lists` truncated to `PER_TICKER` (3).

- [ ] Move the body of `ticker_news` into `ticker_lists`; `ticker_headlines` merges to `PER_SUMMARY`; `ticker_news` truncates each list to 3.
- [ ] Run `cargo test --lib markets::news` → all pass (existing tests cover parse + ticker check).

### Task 2: summary.rs (prompt, clean-up, errors, command) + privacy pin

**Files:** Create `src-tauri/src/markets/summary.rs`; modify `src-tauri/src/markets/mod.rs`, `src-tauri/src/lib.rs` (manage `SummaryState`, register `ticker_summary`), `src-tauri/build.rs` (`"ticker_summary"`), `src-tauri/capabilities/main.json` (`"allow-ticker-summary"`), `src-tauri/tests/privacy_config.rs` (HTTP module + MAIN_PERMS).

**Interfaces — Produces:** `#[tauri::command(async)] ticker_summary(ticker: String, pct: Option<f64>, news: State<NewsState>, state: State<SummaryState>) -> Result<String, String>`; `Ok("")` when no headlines; `Err(<copy above>)` for Ollama off / model missing.

- [ ] Tests first, in `summary.rs`:
  - `prompt_has_ticker_pct_titles_only`: `prompt("AAPL", Some(-2.14), &["A", "B"])` contains `AAPL`, `-2.1%`, `- A`, `- B`, and `No clear reason in the headlines.`
  - `clean_takes_first_line_unquoted_and_short`: `clean("\n\"Shares fell.\"\nMore")` = `Shares fell.`; a 300-char line → 140 chars ending `…`.
  - `clean_drops_preamble`: `clean("Sure! Here is the summary:\nShares fell.")` = `Shares fell.`
  - `error_text_maps_refused_and_missing`: `error_text(None, "connection refused")` = start copy; `error_text(Some(404), "{\"error\":\"model 'llama3.1' not found\"}")` = pull copy.
- [ ] Implement `prompt`, `clean`, `error_text`, `ask(prompt) -> Result<String,String>` (ureq agent: `http_status_as_error(false)`, `max_redirects(0)`, 60 s), `SummaryState { run: Mutex<()>, cache: Mutex<HashMap<String,(Instant,String,String)>> }` (ticker → at, titles key, line), and the command (check ticker → headlines via `ticker_lists` → cache hit? → lock `run` → re-check cache → ask → clean → store).
- [ ] Privacy test: `("src/markets/summary.rs", Some(&["http://127.0.0.1:11434/"]))` and make the prefix check scan `http://` as well as `https://` for every pinned module (sample links in `news.rs` tests are plain `http://` — scan `http://` only where a prefix list names an `http://` address, to keep `news.rs` passing).
- [ ] `cargo test` → all pass. Commit.

### Task 3: UI — hook + Investing + Today

**Files:** Modify `src/lib/api.ts` (`tickerSummary`), `src/today/tickerNews.tsx` (`useTickerSummaries`, `SummaryLine`), `src/money/InvestView.tsx`, `src/today/StocksCard.tsx`, `src/styles.css`; test `src/today/tickerNews.test.ts`.

**Interfaces — Produces:** `useTickerSummaries(rows: {ticker: string; pct: number | null}[], reload?: unknown): Record<string, {text: string; error?: boolean}>` — asks one ticker at a time in sorted order, ignores replies after the ticker set changes. `SummaryLine({ s, onClick? })` renders `<li class="summary-line"><span class="ai-mark">AI</span>…</li>`.

- [ ] Test: hook calls `tickerSummary` sequentially (second call starts after first resolves) and drops a stale reply (mock api).
- [ ] Investing: summary line above the 3 headlines (pct from `heldStocks`). Today: summary line replaces the headline when text is non-empty; click → `shell.switchWorkspace("finance")`; error text shows muted in place of the line.
- [ ] `npx tsc --noEmit`, `npx vitest run` → pass. Commit.
