# Browser Phase 4b (Ad and Tracker Blocker) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every browser tab blocks ads and trackers with bundled EasyList + EasyPrivacy rules, converted in Rust and compiled by WebKit; the owner can switch blocking off per site from the safety seal.

**Architecture:** A pure Rust converter turns the bundled Adblock Plus lists into WebKit content-blocker JSON chunks. At start, on the main thread, each chunk is looked up or compiled in `WKContentRuleListStore` and kept in main-thread state. Each tab's `WKUserContentController` gets the lists; a tab opens at `about:blank`, gets the lists, then navigates. Off hosts live in `browser.sqlite` v3; a page on an off host gets no lists (decided in Rust at each navigation).

**Tech Stack:** Rust (objc2 0.6, objc2-web-kit 0.3.2, block2 0.6 — all already in Cargo.lock), Tauri 2, React/TS.

**Spec:** `docs/superpowers/specs/2026-11-08-step6-browser-design.md` §2.5, §2.12, §3 and **§11 (phase 4b addendum; §11 wins)**.

## Global Constraints

- Privacy-critical: `src-tauri/src/browser/*`, `capabilities/main.json`, `tests/privacy_config.rs`. **No network at run time**: the lists are `include_str!` of committed files; no HTTP client anywhere in `src/browser/`. The privacy test must also assert that `src/browser/adblock/` contains no `ureq`/`reqwest`/`http` client use and that `easylist.txt`/`easyprivacy.txt` are included with `include_str!`.
- New direct deps (justify in the PR: already in `Cargo.lock`, so no new crate): `objc2 = "0.6"`, `block2 = "0.6"`, `objc2-web-kit = { version = "0.3.2", default-features = false, features = ["std", "WKContentRuleList", "WKContentRuleListStore", "WKUserContentController", "block2"] }` (adjust feature names to what 0.3.2 actually requires; keep the list minimal). macOS only: `[target.'cfg(target_os = "macos")'.dependencies]`; on other platforms the blocker is a no-op.
- All `unsafe` FFI lives in one file, `src-tauri/src/browser/adblock/webkit.rs`, each block with a `// SAFETY:` comment.
- Lists: `src-tauri/adblock/easylist.txt`, `src-tauri/adblock/easyprivacy.txt` downloaded from `https://easylist.to/easylist/easylist.txt` and `https://easylist.to/easylist/easyprivacy.txt` **once, by the developer, with curl**; `src-tauri/adblock/LICENSE.md` states the licence (GPLv3 / CC BY-SA 3.0, "© The EasyList authors, https://easylist.to/"), the download date and each list's `! Version:` line. `tools/adblock/update.sh` repeats the download (developer use only, never called by the app).
- Chunk size: at most 50 000 rules per compiled list. Identifier: `adblock-<n>-<first 16 hex of a stable hash of the chunk JSON>` (use a simple stable hash such as FNV-1a written in a few lines; no new crate).
- Commits: fewer than 5 hand-written files each (the two list files go in their own `chore:` commit); each compiles alone; conventional; trailer `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Cargo from `src-tauri/` with `CARGO_TARGET_DIR=/Users/ganggang/coding_projects/big-app/src-tauri/target`; `rustfmt --edition 2024` only on changed files; clippy: no warnings in touched files.

## Review Focus

1. **A rule the converter cannot express must be skipped, never turned into a broader rule** (an overly broad `url-filter` would block whole sites) — converter tests include tricky rules.
2. **WebKit's regex subset:** `url-filter` must use only what WebKit accepts (no `|` alternation, no `{n}`, no `\d`, no lookarounds; `.*`, `[...]`, `?`, `+`, `^`, `$`, escaped dots). A compile failure of one chunk must not break browsing (log it; the tab still loads).
3. **First page load is blocked too** (tab opens at `about:blank`, lists attached, then navigation) — hand check.
4. **Private tabs get the lists too**, and the off list only ever holds hosts the owner switched off in the seal menu (never a URL, never a visited site) — hand check.
5. **App start time:** first-ever compile of ~100k rules can take seconds; it must not block the UI (async completion) — hand check.

---

### Task 1: Bundled lists and the converter

**Files:**
- Create: `src-tauri/adblock/easylist.txt`, `src-tauri/adblock/easyprivacy.txt` (own `chore:` commit), `src-tauri/adblock/LICENSE.md`, `tools/adblock/update.sh`
- Create: `src-tauri/src/browser/adblock/mod.rs` (just `pub mod convert;` for now), `src-tauri/src/browser/adblock/convert.rs`
- Modify: `src-tauri/src/browser/mod.rs` (`pub mod adblock;`)

**Interfaces:**
- Produces (`convert.rs`): `pub fn convert(list: &str) -> Vec<serde_json::Value>` (WebKit rule objects, order kept: blocking rules, then `ignore-previous-rules` for `@@` exceptions after them, then `css-display-none` rules); `pub fn chunks(rules: &[serde_json::Value], max: usize) -> Vec<String>` (JSON array strings); `pub fn bundled() -> Vec<String>` (converts `include_str!("../../../adblock/easylist.txt")` + easyprivacy, chunks of 50 000); `pub fn list_id(n: usize, json: &str) -> String`; (no allow list: per-site off works by not attaching lists, see Task 3).
- [ ] **Step 1:** Download the two lists with curl into `src-tauri/adblock/`, write LICENSE.md and update.sh; commit `chore: bundle EasyList and EasyPrivacy with their licence notice`.
- [ ] **Step 2: Failing tests** (in `convert.rs`): `||ads.example.com^` → `{"trigger":{"url-filter":"^[^:]+://+([^:/]+\\.)?ads\\.example\\.com[/:?]?"…},"action":{"type":"block"}}` (exact regex form is the implementer's choice but must anchor to the host and escape dots — assert with a WebKit-subset check function and by matching sample URLs with the `regex` crate in tests only if it is already a dependency; otherwise assert the string); `$third-party` → `"load-type":["third-party"]`; `$script,image` → `"resource-type":["script","image"]`; `$domain=a.com|~b.com` → `if-domain`/`unless-domain` (WebKit cannot take both in one rule: then skip the rule); `@@||good.com^` → `ignore-previous-rules`; `##.ad-banner` → `css-display-none` with `url-filter ".*"`; `a.com##.x` → with `if-domain`; skipped: `/regex/`, `$redirect=…`, `$csp=…`, `#?#`, `#@#`, `$removeparam`, `$rewrite`, unknown options, empty patterns, a bare `*`; comments and `[Adblock` headers skipped. `chunks` splits 120 001 rules into 3. `bundled()` returns at least 1 chunk, each parses as JSON, each ≤ 50 000 rules, and no `url-filter` contains `|`, `{`, `\d`, `(?`.
- [ ] **Step 3–4:** implement until green; clippy on touched files; rustfmt.
- [ ] **Step 5: Commit** `feat: convert bundled ad lists to WebKit content-blocker rules` (convert.rs, adblock/mod.rs, browser/mod.rs, LICENSE.md+update.sh may go with step 1).

### Task 2: Per-site off in browser.sqlite

**Files:** Modify `src-tauri/src/browser/db.rs`, `src-tauri/src/browser/tabs.rs`, `src-tauri/src/lib.rs`, `src-tauri/build.rs`; then generated toml (chore); then `capabilities/main.json` + `tests/privacy_config.rs` (grant commit).

**Interfaces:**
- Produces: schema v3 `CREATE TABLE adblock_off(host TEXT PRIMARY KEY); PRAGMA user_version = 3;` in the same transactional chain; `BrowserData` gains `adblock_off: Vec<String>` (sorted); `BrowserDb::set_adblock_off(host: &str, off: bool) -> R<()>` (host lowercased, trimmed; empty → `Err("No site to change.")`); command `browser_adblock_site(app, host: String, off: bool) -> Result<BrowserData, String>` which also calls `adblock::set_off_hosts(&app, data.adblock_off.clone())` (stub in this task; real in Task 3) after the db lock is released.
- [ ] Tests first: `user_version_is_3`, upgrade from v2 keeps folders/pages, off/on round trip, host normalisation. Implement, wire, grant (3 commits as in earlier phases).

### Task 3: WebKit glue

**Files:** Create `src-tauri/src/browser/adblock/webkit.rs`; modify `src-tauri/src/browser/adblock/mod.rs`, `src-tauri/src/browser/mod.rs` (`browser_open`), `src-tauri/src/lib.rs` (start compile in setup), `src-tauri/Cargo.toml`.

**Interfaces:**
- Produces (`adblock/mod.rs`, cross-platform API; macOS calls into `webkit.rs`, others no-op): `pub fn start(app: &AppHandle, off_hosts: Vec<String>)` (main thread: for each `bundled()` chunk, `lookUpContentRuleListForIdentifier`, compile when missing, store the `WKContentRuleList`s in main-thread state; ); `pub fn attach_for(webview: &tauri::Webview, host: &str)` (via `with_webview` → `controller()` as `WKUserContentController`: `removeAllContentRuleLists`, then add every ready list unless `host` is in the off set); `pub fn set_off_hosts(app: &AppHandle, hosts: Vec<String>)` (keeps the off set in memory; the UI reloads the tab after a change); the `on_navigation` handler of each browser webview calls `attach_for` with the target host before the load starts; lists that become ready after a tab opened are attached to all open tabs at that moment.
  - `browser_open`: create the child webview with `WebviewUrl::External("about:blank")`, call `adblock::attach`, then `navigate(url)`. `on_page_load` for `about:blank` must not store anything (it is already not storable).
  - Errors from WebKit (compile failure) are logged with `eprintln!` and ignored; browsing continues.
- [ ] **Step 1:** Add the deps (Global Constraints). `cargo tree -i objc2-web-kit` shows the same version as before (record output in the report).
- [ ] **Step 2:** Implement with `MainThreadMarker`/`run_on_main_thread` as needed, `block2::RcBlock` for completion handlers, and `// SAFETY:` comments. Unit-test what can be tested without WebKit (e.g. the identifier list and the "which lists to attach" order as a pure function).
- [ ] **Step 3: Verify** `cargo build`, `cargo test --lib browser`, `cargo test --test privacy_config` (add the Global Constraints assertions), clippy on touched files. Hand checks (NOT RUN by the worker): ads gone on a news site; first load blocked; start time normal after the first run; a broken site works after "Block Ads on This Site" is off.
- [ ] **Step 4: Commits** (< 5 files each): `chore: use objc2-web-kit directly (already in the lock file)`, `feat: compile ad-block lists in WebKit and attach them to every tab`.

### Task 4: Seal menu

**Files:** Modify `src/browser/BrowserView.tsx`, `src/browser/menus.ts`, `src/lib/api.ts`, `src/browser/tabs.ts` (type `adblock_off: string[]` on `BrowserData`).

**Interfaces:**
- Produces: `browserAdblockSite(host, off)` wrapper; `sealMenu(blocking: boolean, act: (off: boolean) => void)` — native popup: a disabled info line ("Secure connection" or "Not secure"), separator, `CheckMenuItem` "Block Ads on This Site" checked when `blocking`. The seal becomes a button (only for http/https pages); choosing the item calls the command with the page host (`new URL(url).hostname`), applies the returned data, and reloads the visible tab.
- [ ] Implement; `npx tsc --noEmit`, `npx vitest run`. A pure `hostOf(url)` helper with tests if added. Commit `feat: switch the ad blocker off per site from the safety seal`.

### Task 5: PR and owner hand check

- [ ] PR: what changed; licence note; dependency justification (`cargo tree` proof that no new crate); privacy (lists bundled, no run-time download, off-list holds hosts only); test output; hand checks from Tasks 3–4.
