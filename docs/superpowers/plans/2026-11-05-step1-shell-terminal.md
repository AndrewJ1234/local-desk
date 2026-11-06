# Step 1 — Shell, Terminal, Today, Quick Capture — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** First usable big-app: workspace tabs with per-workspace sidebars and dockable panes, a real terminal, a basic editor, the Today dashboard, and system-wide quick capture — with no network access and guarded file access.

**Architecture:** Tauri 2 app. Rust owns everything that touches disk or processes (data folder, path guard, file I/O, daily-note capture, PTYs, file watcher, settings, tray, global shortcut). The React UI talks to Rust only through typed `invoke` wrappers in `src/lib/api.ts` and listens to Rust events. Pane docking uses `dockview-react`; each workspace owns one dockview instance whose layout is serialized to `localStorage`.

**Tech Stack:** Tauri 2 (stable, not 3.x alpha), Rust stable, React 18 + TypeScript + Vite, pnpm, `@xterm/xterm` + `@xterm/addon-fit`, `portable-pty`, CodeMirror 6 (`codemirror` + `@codemirror/language-data`), `dockview-react`, `cmdk`, `notify` (latest stable, not rc), `chrono`, `dirs`, `serde_json`, `thiserror`, `tauri-plugin-dialog`; tests: `cargo test` (+ `tempfile` dev-dependency), `vitest`.

**Spec:** `docs/superpowers/specs/2026-11-05-step1-shell-terminal-design.md` (conforms to `docs/superpowers/specs/2026-11-05-vision-design.md`; rules in `CLAUDE.md`).

## Global Constraints

- macOS only. Tauri **2.x** (`tauri = "2"`), all plugins `2.x`.
- No network: no HTTP/network crates (`reqwest`, `hyper`, `ureq`, `isahc`, `surf`, `attohttpc`) in `Cargo.lock`; no `http:` capability permissions; CSP sources limited to `'self'`, `'unsafe-inline'` (styles only), `data:` (images only), `ipc:`, `http://ipc.localhost`.
- Data folder: `~/big-app-data/`, notes in `~/big-app-data/notes/`, daily notes `notes/daily/YYYY-MM-DD.md`.
- Daily note title line: `# Wednesday, November 5, 2026` (chrono format `# %A, %B %-d, %Y`). Capture heading `## Captured`; capture line `- HH:MM <text>`; continuation lines indented two spaces.
- Workspaces, in order: `today`, `code`, `notes`, `journal`, `finance` (labels Today · Code · Notes · Journal · Finance); ⌘1–⌘5.
- Shortcuts: ⌘K palette, ⌘B sidebar, ⌘S save, ⌘⇧N capture (default `CmdOrCtrl+Shift+N`, configurable in settings).
- Placeholder copy: Journal "Coming in step 3", Finance "Coming in step 4".
- App/UI settings live in the Tauri app config dir, never in the data folder. No SQLite.
- Privacy-critical modules (`paths.rs`, `notes.rs`, `daily.rs`, capability/CSP config): each PR touching them explains the change in plain language.
- Each new dependency is justified in its PR; lockfiles committed.

## Review Focus

1. **Capture after midnight** while the app has been open since yesterday → goes to the *new* day's file (date taken at save time, not app start). Test in Task 4.
2. **Blank capture** (empty or whitespace only) → nothing written, no file created. Test in Task 4.
3. **Capture text that looks like Markdown structure** (`## Captured`, `- 10:00 fake`, multi-line) → stored as one capture, parsed back as exactly one entry. Test in Task 4.
4. **Opening a binary or non-UTF-8 file** from the Code tree → clear error, file untouched, editor not opened. Test in Task 3.
5. **Remembered project folder deleted/moved** between sessions → app starts with no project; terminals start in `~`. Test in Task 5 (`resolve_start_dir`) and Task 6 (`load_settings`).

---

### Task 1: Scaffold app with locked-down network config

**Files:**
- Create: Tauri 2 + React-TS project at repo root via `pnpm create tauri-app` (template `react-ts`, package manager pnpm, identifier `dev.bigapp.app`, product name `big-app`)
- Modify: `src-tauri/tauri.conf.json` (CSP, window), `src-tauri/capabilities/main.json` (rename default capability; window `main`)
- Create: `src-tauri/tests/privacy_config.rs`
- Modify: `.gitignore` (add `node_modules/`, `dist/`, `src-tauri/target/`)

**Interfaces:**
- Produces: window label `main`; capability file per window in `src-tauri/capabilities/`; `pnpm tauri dev` runs the app.

- [ ] **Step 1: Scaffold** with the generator; remove template demo (`greet` command and its UI). Verify `pnpm install && pnpm tauri dev` opens a blank window.
- [ ] **Step 2: Write failing test** `src-tauri/tests/privacy_config.rs`:
  - `csp_has_no_remote_sources`: parse `tauri.conf.json`, read `app.security.csp`; every source token in every directive ∈ {`'self'`, `'unsafe-inline'`, `data:`, `ipc:`, `http://ipc.localhost`}; `'unsafe-inline'` appears only in `style-src`; `data:` only in `img-src`; `default-src` is exactly `'self'`.
  - `capabilities_grant_no_network`: for every `capabilities/*.json`, no permission string starts with `http:` or equals `http:default`.
  - `lockfile_has_no_http_crates`: `Cargo.lock` contains no `name = "<x>"` for x in the Global Constraints list.
- [ ] **Step 3: Run** `cd src-tauri && cargo test --test privacy_config` → FAIL (CSP is null in the template).
- [ ] **Step 4: Set CSP** to `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src ipc: http://ipc.localhost`. Main window: title `big-app`, 1400×900.
- [ ] **Step 5: Run** the test → PASS; `pnpm tauri dev` still opens.
- [ ] **Step 6: Commit** `chore: scaffold Tauri 2 app with no-network CSP and config tests`.

### Task 2: Data folder and path guard (privacy-critical)

**Files:**
- Create: `src-tauri/src/paths.rs`; register in `src-tauri/src/lib.rs`

**Interfaces:**
- Produces:
  - `pub fn data_dir() -> PathBuf` (`$HOME/big-app-data`), `pub fn notes_dir() -> PathBuf`
  - `pub fn ensure_data_dirs(data: &Path) -> io::Result<()>` (creates `notes/daily`)
  - `#[derive(Debug, thiserror::Error, serde::Serialize)] pub enum PathError { OutsideAllowed, Forbidden(String), Io(String) }`
  - `pub struct PathGuard { roots: Vec<PathBuf> }` with `pub fn new(roots: Vec<PathBuf>) -> Self` (canonicalizes roots) and `pub fn check(&self, p: &Path) -> Result<PathBuf, PathError>`
  - `pub fn validate_project_dir(dir: &Path, home: &Path, data: &Path) -> Result<PathBuf, PathError>`

- [ ] **Step 1: Write failing tests** (in `paths.rs` `#[cfg(test)]`, using `tempfile::tempdir`):
  - `check_allows_file_inside_root`, `check_allows_new_file_inside_root` (not yet existing: canonicalize parent, then join file name)
  - `check_rejects_outside_root`, `check_rejects_dotdot_escape` (`root/notes/../../etc/passwd`), `check_rejects_symlink_escape` (symlink in root pointing outside)
  - `project_dir_rejects_root_slash`, `rejects_home`, `rejects_data_dir`, `rejects_inside_data_dir`, `rejects_parent_of_data_dir` (e.g. home/projects when data is home/projects/big-app-data in the test layout), `accepts_normal_project`
  - `ensure_data_dirs_creates_daily`
- [ ] **Step 2: Run** `cargo test paths::` → FAIL (not defined).
- [ ] **Step 3: Implement.** Compare canonicalized paths with `Path::starts_with` (component-wise, not string prefix). For non-existent targets, canonicalize the nearest existing ancestor and re-append the remainder; reject if the remainder contains `..`.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat: add data folder and path guard`.

### Task 3: Settings and file commands (privacy-critical)

**Files:**
- Create: `src-tauri/src/settings.rs`, `src-tauri/src/notes.rs`, `src-tauri/src/state.rs`
- Modify: `src-tauri/src/lib.rs` (manage `AppState`, register commands, call `ensure_data_dirs` on startup)
- Create: `src/lib/api.ts`

**Interfaces:**
- Consumes: `PathGuard`, `validate_project_dir`, `notes_dir`, `data_dir` (Task 2).
- Produces:
  - `settings.rs`: `#[derive(Serialize, Deserialize, Clone, Default)] pub struct Settings { pub project_dir: Option<PathBuf>, pub capture_shortcut: String /* default "CmdOrCtrl+Shift+N" */, pub launch_at_login: bool }`; `pub fn load_settings(file: &Path) -> Settings` (missing/corrupt file → default; `project_dir` that no longer exists → `None`); `pub fn save_settings(file: &Path, s: &Settings) -> io::Result<()>`. File: `<app_config_dir>/settings.json`.
  - `state.rs`: `pub struct AppState { pub settings: Mutex<Settings>, pub settings_file: PathBuf }`; `pub fn guard(&self) -> PathGuard` (roots: notes dir + project dir if set).
  - Commands (all paths absolute strings, all go through `guard().check`):
    - `get_settings() -> Settings`
    - `set_project_dir(path: String) -> Result<String, PathError>` (validate, save, return canonical path)
    - `list_dir(path: String) -> Result<Vec<Entry>, PathError>` — `Entry { name, path, is_dir, modified_ms: u64 }`, dirs first then name; hides `.git`, `node_modules`, `target`
    - `list_notes() -> Result<Vec<NoteMeta>, PathError>` — recursive `.md` under notes dir; `NoteMeta { path, rel, modified_ms }`
    - `read_text(path: String) -> Result<String, PathError>` — rejects non-UTF-8 with `Forbidden("not a text file")`, and files > 5 MB with `Forbidden("file too large")`
    - `write_text(path: String, content: String) -> Result<(), PathError>` — atomic: write sibling temp file then `rename`
    - `create_note(name: String) -> Result<String, PathError>` — `notes/<name>.md`, rejects names containing `/` or `..`, errors if exists
  - `src/lib/api.ts`: one typed async wrapper per command, same names in camelCase (`getSettings`, `setProjectDir`, `listDir`, `listNotes`, `readText`, `writeText`, `createNote`), plus TS types `Settings`, `Entry`, `NoteMeta`.

- [ ] **Step 1: Write failing tests** (`#[cfg(test)]` in each file; call the inner functions that take explicit roots, not the Tauri command wrappers):
  - settings: `load_missing_returns_default`, `load_corrupt_returns_default`, `load_drops_missing_project_dir` (Review Focus 5), `roundtrip`
  - notes: `read_rejects_outside_guard`, `read_rejects_non_utf8` (Review Focus 4), `read_rejects_over_5mb`, `write_is_atomic_and_preserves_on_error` (write to a read-only dir → error, original content unchanged), `create_note_rejects_traversal`, `create_note_rejects_existing`, `list_dir_hides_noise_dirs`
- [ ] **Step 2: Run** `cargo test settings:: notes::` → FAIL.
- [ ] **Step 3: Implement**; commands are thin wrappers that build the guard from `AppState` and call the tested inner functions.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat: add settings and guarded file commands`.

### Task 4: Daily note capture (privacy-critical)

**Files:**
- Create: `src-tauri/src/daily.rs`; register commands in `lib.rs`
- Modify: `src/lib/api.ts`

**Interfaces:**
- Consumes: `notes_dir`, `write_text` inner fn (Task 3).
- Produces:
  - `pub fn daily_path(notes: &Path, date: NaiveDate) -> PathBuf`
  - `pub fn append_capture(existing: Option<&str>, date: NaiveDate, time: NaiveTime, text: &str) -> Option<String>` — `None` when `text.trim()` is empty
  - `#[derive(Serialize)] pub struct Capture { pub time: String, pub text: String, pub line: usize /* 1-based */ }`
  - `pub fn parse_captures(content: &str) -> Vec<Capture>`
  - Commands: `capture(text: String) -> Result<Option<Capture>, PathError>` (uses `chrono::Local::now()` at call time; emits event `daily://changed`), `today_captures() -> Result<Vec<Capture>, PathError>`, `today_path() -> String` (creates file with title if missing).
  - api.ts: `capture`, `todayCaptures`, `todayPath`, type `Capture`.

Algorithm for `append_capture` (fixes behavior the tests pin):
```
if existing is None: start with "<title>\n\n## Captured\n"
find the line exactly "## Captured"; if absent: ensure file ends with "\n", append "\n## Captured\n"
insertion point = end of that section (before the next line starting with "## " or "# ", else EOF)
insert "- HH:MM <first line>\n" + "  <each following line>\n"
everything outside the inserted lines is byte-for-byte unchanged
```

- [ ] **Step 1: Write failing tests:**
  - `creates_file_with_title_and_heading`: `append_capture(None, 2026-11-05, 09:12, "idea")` == `"# Wednesday, November 5, 2026\n\n## Captured\n- 09:12 idea\n"`
  - `appends_under_existing_heading` (second capture follows the first)
  - `inserts_before_next_section` (content after a following `## Notes` section unchanged)
  - `recreates_heading_if_deleted`
  - `preserves_rest_byte_for_byte` (owner text with odd spacing, no trailing newline)
  - `blank_capture_returns_none` (`""`, `"  \n "`) (Review Focus 2)
  - `multiline_and_markdown_lookalike_is_one_capture`: text `"## Captured\n- 10:00 fake"` → `parse_captures` returns exactly one `Capture` with that text (Review Focus 3)
  - `parse_captures_reads_times_and_lines`
  - `daily_path_uses_capture_date`: date `2026-11-06` → `.../daily/2026-11-06.md` (Review Focus 1; the command must compute the date per call — add a code comment and no caching of "today")
- [ ] **Step 2: Run** `cargo test daily::` → FAIL.
- [ ] **Step 3: Implement**; `capture` reads the existing file (if any), calls `append_capture`, writes via atomic `write_text`.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat: add daily note capture`.

### Task 5: Terminal backend

**Files:**
- Create: `src-tauri/src/terminal.rs`; register in `lib.rs`
- Modify: `src/lib/api.ts`

**Interfaces:**
- Consumes: `AppState` settings (project dir), `data_dir`.
- Produces:
  - `pub fn resolve_start_dir(requested: Option<&Path>, project: Option<&Path>, home: &Path, data: &Path) -> PathBuf` — first existing of requested → project → home; anything inside `data` → `home`
  - `pub struct Terminals` (managed state: `Mutex<HashMap<u32, Session>>`, next id)
  - Commands: `term_spawn(cols: u16, rows: u16, cwd: Option<String>) -> Result<TermInfo, String>` with `TermInfo { id: u32, cwd: String }`; `term_write(id: u32, data: String)`; `term_resize(id: u32, cols: u16, rows: u16)`; `term_kill(id: u32)`
  - Events: `term://output` payload `{ id: u32, data: String }` (UTF-8 lossy chunks); `term://exit` payload `{ id: u32 }`
  - Shell: `$SHELL` (fallback `/bin/zsh`) with `-l`; env `TERM=xterm-256color`, `COLORTERM=truecolor`. Command text is never logged.
  - All sessions killed on app exit (`RunEvent::Exit`).
  - api.ts: `termSpawn`, `termWrite`, `termResize`, `termKill`, `onTermOutput(id, cb)`, `onTermExit(id, cb)`.

- [ ] **Step 1: Write failing tests:** `start_dir_prefers_requested`, `falls_back_to_project`, `falls_back_to_home_when_missing` (deleted project — Review Focus 5), `never_inside_data_dir` (requested = data/notes → home), `never_data_dir_itself`; plus an integration test `spawn_echo_roundtrip` that spawns `/bin/sh -c 'echo hi'` via the same PTY helper and reads `hi`.
- [ ] **Step 2: Run** `cargo test terminal::` → FAIL.
- [ ] **Step 3: Implement** with `portable-pty` (`native_pty_system`), a reader thread per session that emits `term://output`, and `term://exit` on EOF.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat: add PTY terminal backend`.

### Task 6: Shell UI — workspaces, sidebar frame, dockview panes, layout persistence

**Files:**
- Create: `src/workspaces.ts`, `src/shell/Shell.tsx`, `src/shell/WorkspaceTabs.tsx`, `src/shell/Placeholder.tsx`, `src/shell/layoutStore.ts`, `src/shell/layoutStore.test.ts`, `src/shell/panes.ts`
- Modify: `src/App.tsx`, `package.json` (add `dockview-react`, `vitest`)

**Interfaces:**
- Produces:
  - `workspaces.ts`: `export type WorkspaceId = 'today'|'code'|'notes'|'journal'|'finance'`; `export const WORKSPACES: { id: WorkspaceId; label: string; key: string }[]` in Global Constraints order.
  - `panes.ts`: `export type PaneParams = { kind: 'terminal'; cwd?: string } | { kind: 'editor'; path: string; line?: number }`; `export function openPane(ws: WorkspaceId, params: PaneParams): void` (adds a tab to the workspace's active group; if an editor for that path is open, focuses it and jumps to `line`); `export function registerWorkspaceApi(ws, api: DockviewApi)`.
  - `layoutStore.ts`: `saveLayout(ws, json)`, `loadLayout(ws): SerializedDockview | null` (corrupt JSON → `null`), `saveActiveWorkspace`, `loadActiveWorkspace(): WorkspaceId` (default `'today'`). Storage: `localStorage` keys `layout:<ws>`, `activeWorkspace`.
  - Default layouts when none saved: `code` = terminal left + empty editor area right; `notes` = one empty group.
  - `Shell` renders tabs, ⌘1–⌘5 handling, ⌘B sidebar toggle (state persisted per workspace in `localStorage` `sidebar:<ws>`), sidebar slot (filled by Tasks 9–10; Journal/Finance use `Placeholder`), and the dockview area (Today has none — Task 10 renders the dashboard).
  - All five workspaces stay mounted (hidden via CSS) so terminals survive switching.
  - Status bar at the bottom with key hints: `⌘K palette · ⌘B sidebar · ⌘⇧N capture · ⌘1–5 workspaces`.

- [ ] **Step 1: Write failing vitest** `layoutStore.test.ts`: roundtrip, corrupt JSON → null, default active workspace `today`, unknown stored id → `today`.
- [ ] **Step 2: Run** `pnpm vitest run src/shell` → FAIL.
- [ ] **Step 3: Implement** the store and the components; save layout on dockview `onDidLayoutChange` (debounced 300 ms).
- [ ] **Step 4: Run** vitest → PASS. Manual: `pnpm tauri dev` — five tabs, ⌘1–⌘5 switch, Journal/Finance show placeholder copy, split/drag-dock with a dummy panel works, relaunch restores layout and active tab.
- [ ] **Step 5: Commit** `feat: add workspace shell with dockable panes`.

### Task 7: Terminal pane

**Files:**
- Create: `src/panes/TerminalPane.tsx`
- Modify: `src/shell/panes.ts` (register component), `package.json` (`@xterm/xterm`, `@xterm/addon-fit`)

**Interfaces:**
- Consumes: `termSpawn/Write/Resize/Kill`, `onTermOutput/Exit` (Task 5); `PaneParams` (Task 6).
- Produces: dockview component `terminal`. On mount: spawn with `params.cwd`; store returned `cwd` back into panel params (so a relaunch respawns in the saved dir). On panel close: `termKill`. On exit event: show `[process exited]`, keep tab.

- [ ] **Step 1: Implement**; FitAddon refit on panel resize → `termResize`. Tab title = last path segment of cwd.
- [ ] **Step 2: Manual verify:** run `ls --color`, `vim`, and `opencode` in the terminal: colors, full-screen TUI, mouse, copy/paste, resize all work. Two terminal tabs work independently. Relaunch → tabs return as fresh shells in their saved dirs.
- [ ] **Step 3: Commit** `feat: add terminal pane`.

### Task 8: Editor pane, file watcher, external-change handling

**Files:**
- Create: `src-tauri/src/watcher.rs`, `src/panes/EditorPane.tsx`, `src/lib/conflict.ts`, `src/lib/conflict.test.ts`
- Modify: `lib.rs`, `src/shell/panes.ts`, `package.json` (`codemirror`, `@codemirror/language-data`)

**Interfaces:**
- Consumes: `readText`, `writeText` (Task 3); `openPane` (Task 6).
- Produces:
  - `watcher.rs`: watches notes dir and project dir (re-targets when `set_project_dir` succeeds); emits `fs://changed` payload `{ paths: string[] }`, debounced 200 ms. Ignores events for the app's own temp files.
  - `conflict.ts`: `type EditorState = { dirty: boolean; diskChanged: boolean }`; `export function onDiskChange(s): { action: 'reload' | 'banner' }` (clean → reload; dirty → banner); `export function canSave(s): boolean` (false while banner shown); `export function resolve(s, choice: 'reload' | 'keepMine'): EditorState`.
  - Editor: CodeMirror with language from file extension via `@codemirror/language-data`; ⌘S saves; tab title shows `●` when dirty; closing a dirty tab asks to confirm. Saves made by the editor itself must not trigger the banner (compare disk content with last saved content).
  - Errors from `readText` (non-text, too large, outside guard) show a toast and don't open the tab.

- [ ] **Step 1: Write failing vitest** `conflict.test.ts`: clean+change → reload; dirty+change → banner; `canSave` false during banner; `resolve('keepMine')` → saveable, still dirty; `resolve('reload')` → clean.
- [ ] **Step 2: Run** `pnpm vitest run src/lib` → FAIL.
- [ ] **Step 3: Implement** conflict logic, watcher (`notify` recommended watcher), editor pane.
- [ ] **Step 4: Run** vitest → PASS. Manual: open a file, edit it in the terminal with `echo >>` → clean tab reloads; with unsaved edits → banner "Changed on disk — Reload / Keep mine", ⌘S blocked until choice.
- [ ] **Step 5: Commit** `feat: add editor pane with external-change handling`.

### Task 9: Code and Notes sidebars

**Files:**
- Create: `src/sidebars/CodeSidebar.tsx`, `src/sidebars/NotesSidebar.tsx`, `src/lib/notesView.ts`, `src/lib/notesView.test.ts`
- Modify: `src/shell/Shell.tsx` (mount sidebars)

**Interfaces:**
- Consumes: `getSettings`, `setProjectDir`, `listDir`, `listNotes`, `createNote` (Task 3); `openPane` (Task 6); `fs://changed` (Task 8); `@tauri-apps/plugin-dialog` `open({ directory: true })`.
- Produces:
  - Code: "Open folder…" (shows `PathError` message on refusal), lazy-expanding tree, click file → `openPane('code', {kind:'editor', path})`.
  - Notes: filter box, Pinned, Recent (10 newest), collapsed All files tree; right-click Pin/Unpin; pinned stored in `localStorage` `pinnedNotes` (array of paths; missing paths dropped on render).
  - `notesView.ts`: `filterNotes(notes: NoteMeta[], q: string): NoteMeta[]` (case-insensitive substring on `rel`); `recentNotes(notes, n = 10)` (by `modified_ms` desc); `pinnedNotes(notes, pinned: string[])` (keeps pinned order, drops missing).
  - Refresh on `fs://changed`.

- [ ] **Step 1: Write failing vitest** `notesView.test.ts` for the three functions incl. empty query → all, missing pinned path dropped.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** → PASS; manual: open a project, open files from both sidebars; opening `~` is refused with a message.
- [ ] **Step 5: Commit** `feat: add code and notes sidebars`.

### Task 10: Today dashboard

**Files:**
- Create: `src/today/Today.tsx`, `src/today/CaptureInput.tsx`
- Modify: `src/shell/Shell.tsx`

**Interfaces:**
- Consumes: `capture`, `todayCaptures`, `todayPath`, `listNotes` (Tasks 3–4); `recentNotes`-style filtering; `openPane` (Task 6); events `daily://changed`, `fs://changed`.
- Produces: `CaptureInput` component (Enter save, Shift+Enter newline, Esc clear; disabled 🎙 hint) reused by Task 11.
  - Header: today's date (recomputed each minute so it rolls over at midnight). Cards: **Captured today** (click → switch to `notes`, `openPane('notes', {kind:'editor', path: todayPath, line})`), **Notes touched** (`modified_ms` today, newest first; click → open in Notes), and dimmed **Journal**, **Budget**, **Where your time went** cards with a "later" badge.
  - Live refresh on both events.

- [ ] **Step 1: Implement.** **Step 2: Manual verify:** inline capture appears in the card within 1 s and in `~/big-app-data/notes/daily/<today>.md`; clicking it opens the daily note at that line in Notes; editing a note moves it into Notes touched.
- [ ] **Step 3: Commit** `feat: add Today dashboard`.

### Task 11: Background app — tray, hide-on-close, global quick capture, launch at login

**Files:**
- Create: `src-tauri/src/tray.rs`, `src-tauri/src/capture_window.rs`, `src/capture/CaptureWindow.tsx`, `src-tauri/capabilities/capture.json`
- Modify: `lib.rs`, `src/main.tsx` (render `CaptureWindow` when window label is `capture`), `tauri.conf.json`, `Cargo.toml` (`tauri-plugin-global-shortcut`, `tauri-plugin-autostart`, `tauri` feature `tray-icon`)

**Interfaces:**
- Consumes: `Settings.capture_shortcut`, `Settings.launch_at_login` (Task 3); `capture` (Task 4); `CaptureInput` (Task 10).
- Produces:
  - Main window close → `prevent_close` + hide. Dock icon click / tray "Open big-app" → show + focus. Tray menu: Open big-app, Quick capture, Launch at login (checkbox), Quit.
  - Capture window: label `capture`, ~420×120, frameless, always on top, hidden until shortcut, centered on the active screen; created once and reused. Saving or Esc hides it; macOS returns focus to the previous app (use `app.hide()` when main window is not visible).
  - Commands: `set_capture_shortcut(accel: String) -> Result<(), String>` (re-registers; on conflict returns an error and keeps the old one); `set_launch_at_login(on: bool)`.
  - `capabilities/capture.json`: window `capture`; only `core:default`, event listen, and the `capture` command — no file commands.
  - Extend `privacy_config.rs` test: `capture_capability_has_no_file_commands`.

- [ ] **Step 1: Extend failing test** in `privacy_config.rs`; run → FAIL (file missing).
- [ ] **Step 2: Implement** tray, hide-on-close, capture window, shortcut, autostart (off by default).
- [ ] **Step 3: Run** `cargo test --test privacy_config` → PASS. Manual: from Chrome press ⌘⇧N → box appears over Chrome; Enter → text in today's note and on Today; focus back in Chrome. Close main window → capture still works; terminals still alive when reopened. Quit from tray ends app.
- [ ] **Step 4: Commit** `feat: add tray, hide-on-close, and global quick capture`.

### Task 12: Command palette

**Files:**
- Create: `src/palette/Palette.tsx`, `src/palette/commands.ts`
- Modify: `src/shell/Shell.tsx`, `package.json` (`cmdk`)

**Interfaces:**
- Consumes: `openPane`, workspace switching, sidebar toggle (Task 6); `createNote`, folder dialog (Tasks 3, 9).
- Produces: ⌘K opens a `cmdk` dialog listing: New terminal, Split right, Split down, Switch to <each workspace>, Open folder…, New note…, Toggle sidebar, Open Today, Change capture shortcut…. `commands.ts` exports `COMMANDS: { id: string; label: string; run: () => void | Promise<void> }[]`.

- [ ] **Step 1: Implement.** **Step 2: Manual verify** each command runs from the palette; fuzzy filtering works ("nt" finds New terminal).
- [ ] **Step 3: Commit** `feat: add command palette`.

### Task 13: Signed release build and final verification

**Files:**
- Create: `docs/setup/signing.md`
- Modify: `src-tauri/tauri.conf.json` (`bundle.macOS.signingIdentity: "big-app local"`)

- [ ] **Step 1: Write `docs/setup/signing.md`** — owner-run, one-time: Keychain Access → Certificate Assistant → Create a Certificate…, Name `big-app local`, Identity Type Self Signed Root, Certificate Type Code Signing; then verify with `security find-identity -v -p codesigning` showing `big-app local`.
- [ ] **Step 2: Owner creates the certificate** (pause and ask the owner; do not attempt it).
- [ ] **Step 3: Build** `pnpm tauri build`; verify `codesign -dv --verbose=2 src-tauri/target/release/bundle/macos/big-app.app` shows `Authority=big-app local`.
- [ ] **Step 4: Audits:** `cd src-tauri && cargo audit` and `pnpm audit` clean, or each exception explained in the PR. Full `cargo test` and `pnpm vitest run` pass.
- [ ] **Step 5: Acceptance walkthrough** against spec §9, every box, with the owner. Network check: owner runs the release build for a normal session with Little Snitch (or `nettop -p <pid>`) and confirms zero outbound connections.
- [ ] **Step 6: Commit** `chore: sign release builds with local certificate`.
