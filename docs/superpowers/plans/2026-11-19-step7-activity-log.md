# Step 7 (Activity Log, Rest) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Time in big-app's Browser is recorded by the visible tab's domain (private tabs: nothing), and time in the Code workspace by the project folder name; habits keep matching.

**Architecture:** The browser module remembers which tab is on screen. A pure function in `habits/sample.rs` builds big-app's sample from the workspace, the shown tab and the project folder; the recorder uses it. The UI habit match checks detail or app.

**Tech Stack:** Rust (Tauri 2), TypeScript, vitest.

**Spec:** `docs/superpowers/specs/2026-11-19-step7-activity-log-design.md`.

## Global Constraints

- Privacy-critical: `src-tauri/src/habits/*`, `src-tauri/src/browser/*`. Only a registrable domain or a project folder name (no `/`) may reach `add_usage`. A private shown tab records nothing. No new tables, columns, commands, grants or dependencies.
- Commits: fewer than 5 hand-written files each; each builds alone; conventional; trailer `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Cargo from `src-tauri/` with `CARGO_TARGET_DIR=/Users/ganggang/coding_projects/big-app/src-tauri/target`; `rustfmt --edition 2024` only on changed files; clippy: no warnings in touched files.

## Review Focus

1. A private tab on screen → no row at all (not even the app).
2. The project detail is only the last path part; a path with `/` never reaches the db.
3. The shown-tab id stays correct when tabs switch, the Browser hides for a popover, or a tab closes (no stale URL from a closed or hidden tab is recorded while another workspace is in front — the recorder only asks when the workspace is "Browser").
4. Existing habits ("Coding", "Instagram", "X") keep or gain the right time.

---

### Task 1: Rust — big-app reports its domain and project

**Files:** Modify `src-tauri/src/browser/mod.rs`, `src-tauri/src/habits/sample.rs`, `src-tauri/src/habits/recorder.rs` (and `src-tauri/src/habits/db.rs` only for the column comment).

**Interfaces:**
- `browser/mod.rs`: a private `static SHOWN: Mutex<Option<u32>>`; `browser_place` sets it to `Some(id)` when it shows a tab and to `None` when it hides the tab that is currently shown; `browser_close` clears it if it is that id. `pub fn shown_tab(app: &AppHandle) -> Option<(u32, Option<String>)>` (id and `webview.url()` as a string; `None` when nothing is shown or the webview is gone).
- `habits/sample.rs`: `Sample` gains `project: Option<String>`; `pub fn project_name(dir: &Path) -> Option<String>` (last component, `None` for an empty/root path); `pub fn big_app_sample(ws: &str, shown: Option<(bool /*private*/, Option<String> /*url*/)>, project: Option<String>) -> Option<Sample>` — `None` when `ws == "Browser"` and the shown tab is private; for `"Browser"` with a non-private tab: `browser = Some(BrowserTab { url, private: false })`; for `"Code"`: `project`; otherwise neither; app = `format!("big-app · {ws}")`. `to_record` returns `(app, domain.or(project))` (domain from the browser URL as today).
- `recorder.rs`: when `pid == me`, use `big_app_sample(&ws, shown, project)` where `shown = browser::shown_tab(&app).map(|(id, url)| (browser::is_private(id), url))` (only asked when `ws == "Browser"`), `project` from `AppState.settings.project_dir` via `project_name` (only when `ws == "Code"`); `None` → `continue`.
- [ ] **Step 1: Failing tests** in `sample.rs`: private shown tab → `None`; shown `https://www.instagram.com/p/1` → record `("big-app · Browser", Some("instagram.com"))`; Browser with nothing shown → `("big-app · Browser", None)`; Code with `/Users/x/coding_projects/big-app` → `("big-app · Code", Some("big-app"))`; Code with no project → `("big-app · Code", None)`; `project_name("/")` → `None`; a project name never contains `/`; Today → `("big-app · Today", None)`.
- [ ] **Step 2–4:** run → FAIL; implement; `cargo test --lib habits browser`, `cargo test --test privacy_config`, clippy on touched files → pass; rustfmt.
- [ ] **Step 5: Commit** `feat: big-app's Browser and Code report their site and project to screen time`.

### Task 2: Habits match detail or app

**Files:** Modify `src/habits/stats.ts`, its test file, and the `UsageRow` doc comment in `src/lib/api.ts`.

**Interfaces:** `matches(h, r) = h.targets.includes(r.domain) || h.targets.includes(r.app)` (empty domain never matches).
- [ ] Tests first: a `big-app · Code` row with domain `big-app` counts for a habit targeting `big-app · Code`; a `big-app · Browser` row with `instagram.com` counts for `instagram.com`; a Chrome row with `x.com` still counts for `x.com`; a row with empty domain does not match an empty target. Implement; `npx tsc --noEmit`, `npx vitest run`. Commit `fix: habits count a row by its site or project and by its app`.

### Task 3: PR and owner hand check
- [ ] PR to `dev`: what changed, privacy in plain language (domain only; private tabs nothing; project folder name only), tests, hand checks: browse instagram.com in big-app for a few minutes → Habits "Instagram" grows; a private tab adds nothing; Code workspace time still counts for "Coding".
