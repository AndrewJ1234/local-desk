# Step 8 part 1 (Headlines per Holding) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Show the newest Yahoo headlines for each held stock in Finance → Investing (3) and the Today stocks card (1), fetched in Rust by ticker only.

**Architecture:** `markets/news.rs` gains a checked per-ticker feed and a cached `ticker_news` command; the UI asks for current holdings' tickers and renders headlines with the existing open-in-Browser path.

**Tech Stack:** Rust (ureq, already used here), React/TS, vitest.

**Spec:** `docs/superpowers/specs/2026-11-19-step8-holdings-news-design.md`.

## Global Constraints
- Privacy-critical: `src-tauri/src/markets/news.rs`, `capabilities/main.json`, `tests/privacy_config.rs`. Only ticker symbols leave the Mac. The new URL prefix `https://feeds.finance.yahoo.com/rss/2.0/headline` is added to news.rs's pinned list in the privacy test. No new dependency.
- New command: `build.rs` COMMANDS, `lib.rs`, generated toml in its own `chore:` commit, grant in `main.json` + `MAIN_PERMS` in its own commit.
- Commits: fewer than 5 hand-written files each; each builds alone; conventional; trailer `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Cargo from `src-tauri/` with `CARGO_TARGET_DIR=/Users/ganggang/coding_projects/big-app/src-tauri/target`; rustfmt only changed files; clippy: no warnings in touched files.
- UI: app tokens, neutral greys, one line per headline: title (ellipsis) · site · age, `var(--faint)` meta; reuse the Today card styles and `age()` from `src/today/cards.ts`.

## Review Focus
1. A ticker can never inject into the URL (checked, then percent-safe by construction).
2. No holding detail (shares, amounts) is ever sent — only symbols.
3. One failing ticker does not blank the others; the UI shows nothing (not an error wall) when a stock has no headlines.

### Task 1: Rust — per-ticker headlines
**Files:** `src-tauri/src/markets/news.rs`, `src-tauri/src/lib.rs`, `src-tauri/build.rs`; then generated toml (chore); then `main.json` + `privacy_config.rs` (grant + pinned prefix).
**Interfaces:** `pub fn check_ticker(t: &str) -> Option<String>`; `pub fn ticker_url(t: &str) -> String`; `fn site_of(link: &str) -> String` (host without `www.`); `#[tauri::command] pub fn ticker_news(tickers: Vec<String>, state: State<'_, NewsState>) -> Result<HashMap<String, Vec<Headline>>, String>` (≤ 30 tickers, ≤ 3 newest each, 15 min cache per ticker in `NewsState`, invalid tickers skipped, fetch errors → empty list). Keep the fetch off the main thread the same way `today_news` does.
- [ ] Tests first (spec §5), using a saved sample of the Yahoo feed shape. Implement; register; grant; privacy test prefix. Commits as in Global Constraints.

### Task 2: Finance → Investing headlines
**Files:** `src/lib/api.ts` (`tickerNews(tickers: string[]): Promise<Record<string, Headline[]>>`), `src/money/InvestView.tsx`, `src/styles.css`.
- [ ] Load once when the view shows holdings (tickers with shares > 0), and again on its existing refresh; under each holding, up to 3 headline lines; click → `openInBrowser(link)`. Failure → no headlines, no error text. tsc + vitest. Commit `feat: Investing shows the newest headlines for each holding`.

### Task 3: Today stocks card headline
**Files:** `src/today/StocksCard.tsx`, `src/styles.css` (if needed).
- [ ] Under each stock row, the 1 newest headline (same line format, same click). Use the same `tickerNews` call (the Rust cache makes the second view cheap). tsc + vitest. Commit `feat: Today's stocks show each stock's newest headline`.

### Task 4: PR and owner hand check
- [ ] PR: what, privacy (tickers only; pinned address), tests, hand checks (Investing shows 3 per holding, Today 1, click opens Browser, no key needed).
