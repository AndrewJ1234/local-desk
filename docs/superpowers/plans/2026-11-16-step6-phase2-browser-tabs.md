# Browser Phase 2 (Tabs, Spaces, Sleeping) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The Browser workspace gets a tab row, spaces, automatic sleeping tabs with Keep Awake, tabs that come back after a restart, and menu shortcuts that work while a page has focus.

**Architecture:** `browser.sqlite` (written only by `src-tauri/src/browser/db.rs`) holds spaces and tabs. Every command that changes them returns the full `BrowserData`, so the UI only shows what Rust stored. A tab's database id is the number in its webview label `browser-<id>`. The UI decides which tabs stay awake with a pure function and closes the other webviews. Tab and space menus are native menus built from JS (`@tauri-apps/api/menu`), so they draw above the page.

**Tech Stack:** Tauri 2 (`unstable` child webviews, `tauri::menu`), rusqlite, React/TypeScript, vitest.

**Spec:** `docs/superpowers/specs/2026-11-08-step6-browser-design.md`, §2 items 2, 3, 10 and 15, §3, and **§7 (phase 2 addendum; §7 wins where they differ)**. Prototype: `.superpowers/brainstorm/18469-1794879150/content/browser-phase2-v2.html`.

## Global Constraints

- Privacy-critical files: `src-tauri/src/browser/*`, `capabilities/main.json`, `tests/privacy_config.rs`. Explain each change to them in plain language in the PR.
- No new dependencies. No `ureq` in `src-tauri/src/browser/`.
- Only `browser/db.rs` opens or writes `browser.sqlite` (`paths::data_dir().join("browser.sqlite")`).
- New commands: listed in `build.rs` `COMMANDS`, granted in `capabilities/main.json` only, listed in `MAIN_PERMS` in `tests/privacy_config.rs`. Generated permission files go in their own `chore:` commit.
- Commits: fewer than 5 files each, and each commit type-checks alone. Conventional commits with the `Co-Authored-By` line.
- Run `rustfmt` on the Rust files you change only. Never run `cargo fmt`.
- Worktree setup: `ln -s /Users/ganggang/coding_projects/big-app/node_modules node_modules` (never commit it), and `CARGO_TARGET_DIR=/Users/ganggang/coding_projects/big-app/src-tauri/target` for cargo.
- UI: `.superpowers/design/apple-DESIGN.md` and the app's dark tokens. Neutral greys, no blue fills. Selected tab = `var(--pressed)` overlay. Tab row 29 px, text 11.5 px, letter tile 14 px. When a tab is narrower than 48 px, only its tile shows.
- **Keep Awake tile:** background `#ffd60a`, dark moon (`#1e1e20`) in place of the letter. **Sleeping tab:** hollow tile (1 px `var(--faint)` inset outline, no fill) and a `var(--faint)` title.
- Space colors (stored as names): `blue #0a84ff`, `green #32d74b`, `orange #ff9f0a`, `red #ff453a`, `purple #bf5af2`, `gray #98989d`. The first space is "Personal", `blue`.
- Awake tabs: the visible tab, plus the **4** most recently seen tabs across **all** spaces, plus Keep Awake tabs.

## Review Focus

1. **Closing the last tab of a space** must leave one empty tab, not a space with no tabs (test in Task 1).
2. **Deleting the last space** must be refused; deleting the active space must switch to another space and close the deleted tabs' webviews (tests in Task 1 and Task 2).
3. **A page event for a tab that was just closed** (a title arrives after ⌘W) must be ignored, not raise an error or create a row (test in Task 1).
4. **Fast tab clicks** must never call `browser_open` twice for one id ("already open") or leave two webviews shown (test of `syncPlan` in Task 4).
5. **Restart with an empty visible tab** (no URL) must open no webview and must show the address field ready for typing (hand check, Task 6).

---

### Task 1: `browser.sqlite` storage

**Files:**
- Create: `src-tauri/src/browser/db.rs`
- Modify: `src-tauri/src/browser/mod.rs` (add `pub mod db;` only)

**Interfaces:**
- Produces (Rust, `crate::browser::db`):
  - `pub const COLORS: [&str; 6] = ["blue","green","orange","red","purple","gray"];`
  - `#[derive(Serialize, Clone, Debug, PartialEq)] pub struct Space { pub id: u32, pub name: String, pub color: String }` (in `ord` order)
  - `#[derive(Serialize, Clone, Debug, PartialEq)] pub struct Tab { pub id: u32, pub space: u32, pub url: String, pub title: String, pub seen_ms: i64, pub keep_awake: bool }` (in `ord` order within a space). Column `keep_awake` is §3's `awake`.
  - `#[derive(Serialize, Clone, Debug, PartialEq)] pub struct BrowserData { pub spaces: Vec<Space>, pub tabs: Vec<Tab> }`
  - `impl BrowserDb`: `open(path: &Path) -> R<BrowserDb>`; `data() -> R<BrowserData>`; `add_space(name: &str, color: &str, now_ms: i64) -> R<u32>` (also adds one empty tab, returns the space id); `rename_space(id: u32, name: &str) -> R<()>`; `delete_space(id: u32) -> R<Vec<u32>>` (returns the deleted tab ids); `add_tab(space: u32, at: usize, url: &str, now_ms: i64) -> R<u32>`; `delete_tab(id: u32, now_ms: i64) -> R<()>`; `set_seen(id: u32, now_ms: i64) -> R<()>`; `set_keep(id: u32, keep: bool) -> R<()>`; `set_page(id: u32, url: &str, title: Option<&str>) -> R<()>`. `type R<T> = Result<T, String>`.

- [ ] **Step 1: Write the failing tests** in `db.rs` `#[cfg(test)] mod tests`, with a `tempfile::tempdir()` helper like the `db()` helper in `money/db.rs` tests:
  - `new_db_has_personal_with_one_empty_tab`: `data().spaces == [Space{name:"Personal", color:"blue", ..}]`, one tab with `url == ""`.
  - `reopen_keeps_spaces_and_tabs` and `user_version_is_1`.
  - `add_tab_inserts_at_index`: tabs `[a, b]`, `add_tab(s, 1, "x")` → URLs `[a, x, b]`.
  - `deleting_the_last_tab_leaves_one_empty_tab`.
  - `delete_space_removes_its_tabs_and_returns_their_ids`.
  - `the_last_space_cannot_be_deleted`: `delete_space` returns `Err` and data is unchanged.
  - `names_are_trimmed_and_checked`: `""`/`"   "` and names over 40 characters are `Err`; `"  School "` is stored as `"School"`.
  - `colors_outside_the_list_are_refused`: `add_space("x", "#fff", 0)` is `Err`.
  - `set_page_on_a_missing_tab_is_ignored`: `Ok(())` and no new row.
  - `set_page_without_title_keeps_the_title`.
  - `ids_are_not_reused`: delete the newest tab, add a tab, the new id is larger (use `AUTOINCREMENT`).

- [ ] **Step 2: Run them, expect compile failure**
  Run: `cd src-tauri && cargo test --lib browser::db`
  Expected: FAIL (`BrowserDb` not found).

- [ ] **Step 3: Implement `BrowserDb`.** Schema v1 (copy the `money/db.rs` `user_version` pattern):
  ```sql
  CREATE TABLE spaces(id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, color TEXT NOT NULL, ord INTEGER NOT NULL);
  CREATE TABLE tabs(id INTEGER PRIMARY KEY AUTOINCREMENT, space INTEGER NOT NULL, url TEXT NOT NULL DEFAULT '',
    title TEXT NOT NULL DEFAULT '', seen_ms INTEGER NOT NULL, keep_awake INTEGER NOT NULL DEFAULT 0, ord INTEGER NOT NULL);
  CREATE INDEX tabs_space ON tabs(space, ord);
  PRAGMA user_version = 1;
  ```
  The seed ("Personal", `blue`, one empty tab) runs in the same step as the schema. `add_tab` shifts `ord >= at` up by one in a transaction. `delete_space` deletes tabs and the space in one transaction. Rows are never deleted in other tables, because there are none yet.

- [ ] **Step 4: Run the tests**
  Run: `cd src-tauri && cargo test --lib browser::db`
  Expected: all pass. Then `rustfmt --edition 2024 src/browser/db.rs src/browser/mod.rs`.

- [ ] **Step 5: Commit** `feat: browser.sqlite stores spaces and tabs`

### Task 2: Tab and space commands; pages update their tab

**Files:**
- Create: `src-tauri/src/browser/tabs.rs`
- Modify: `src-tauri/src/browser/mod.rs` (`pub mod tabs;`, `browser_close`, write page events to the db), `src-tauri/src/lib.rs` (open the db, `manage`, register commands), `src-tauri/build.rs` (`COMMANDS`)
- Then: generated `src-tauri/permissions/autogenerated/browser_*.toml` (own commit)
- Then: `src-tauri/capabilities/main.json`, `src-tauri/tests/privacy_config.rs` (own commit)

**Interfaces:**
- Consumes: Task 1 `BrowserDb`, `BrowserData`.
- Produces (commands, all take `AppHandle` and/or `State<BrowserState>`; all mutating ones return `Result<BrowserData, String>`):
  - `pub struct BrowserState { pub db: Mutex<Result<BrowserDb, String>> }` with a `with_db` helper like `money/mod.rs`; error text `"Browser tabs are unavailable: {e}"`.
  - `browser_data()`; `browser_space_add(name: String, color: String)`; `browser_space_rename(id: u32, name: String)`; `browser_space_delete(id: u32)` (closes the webview of each returned tab id); `browser_tab_add(space: u32, at: usize, url: String)`; `browser_tab_delete(id: u32)` (closes its webview first); `browser_tab_seen(id: u32)`; `browser_tab_keep(id: u32, keep: bool)`.
  - In `mod.rs`: `browser_close(app, id: u32) -> Result<(), String>`: closes the webview `browser-<id>` if it exists (this is "sleep"; the row stays). Missing webview = `Ok(())`.
  - `browser_tab_add` stores `""` for empty input, else `to_url(&url)` as a string.
  - The `on_page_load(Finished)` and `on_document_title_changed` handlers in `browser_open` call `set_page` on `app.state::<BrowserState>()` before they emit `browser://page`. Errors there are ignored (the page must keep working).
  - `now_ms` comes from `chrono::Local::now().timestamp_millis()` in the command, never from the UI.

- [ ] **Step 1: Write the failing test** in `tests/privacy_config.rs`: extend `browser_module_scripts_and_events_are_fixed` so it reads every `.rs` file in `src/browser/` (not only `mod.rs`) and still finds no `.eval(` other than the two history calls, no `.emit(`, and no `ureq`.
- [ ] **Step 2: Run it** — `cd src-tauri && cargo test --test privacy_config browser_module` — expect PASS for now (only one file exists); the test guards `tabs.rs` from the next step on.
- [ ] **Step 3: Implement the commands and `browser_close`**, open `browser.sqlite` in `lib.rs` setup next to `money.sqlite`, register the 9 commands, add them to `COMMANDS`.
- [ ] **Step 4: Verify** — `cd src-tauri && cargo test --lib browser && cargo clippy --lib -- -D warnings`. Expected: pass, no warnings.
- [ ] **Step 5: Commit** `feat: browser tab and space commands; pages update their tab` (`tabs.rs`, `mod.rs`, `lib.rs`, `build.rs`).
- [ ] **Step 6: Commit generated permissions** — `cargo build` writes `permissions/autogenerated/browser_*.toml`; commit them alone: `chore: generated permissions for browser tab commands`.
- [ ] **Step 7: Grant them** — add the 9 `allow-browser-*` grants to `main.json` and `MAIN_PERMS`. Run `cargo test --test privacy_config` → pass. Commit `feat: grant browser tab commands to the main window only`.

### Task 3: Menu shortcuts work while a page has focus

**Files:**
- Modify: `src-tauri/src/app_menu.rs`, `src-tauri/src/lib.rs` (register `menu_browser_keys`), `src-tauri/build.rs`
- Then: generated `menu_browser_keys.toml` (own commit); `main.json` + `privacy_config.rs` (own commit)
- Then: `src/lib/api.ts`, `src/shell/Shell.tsx`

**Interfaces:**
- Produces (Rust): `fn event_for(id: &str) -> Option<(&'static str, &str)>`, the event name and its payload:
  - `"new-tab"` → `("menu://new-tab", "")`, `"close-tab"` → `("menu://close-tab", "")` (unchanged events).
  - App-wide View items `"ws-1"`…`"ws-6"` (⌘1–⌘6, labels = workspace names in `src/workspaces.ts` order: Browser, Today, Code, Notes, Habits, Finance), `"palette"` (Command Palette, ⌘K), `"go-to-file"` (Go to File, ⌘P), `"sidebar"` (Toggle Sidebar, ⌘B), `"search-notes"` (Search Notes, ⌘⇧F) → `("menu://app", id)`.
  - A top-level **Browser** submenu (id `"browser-menu"`), built **disabled**: `"browser-location"` (Open Location, ⌘L), `"browser-reload"` (Reload, ⌘R), `"browser-back"` (Back, ⌘[), `"browser-forward"` (Forward, ⌘]), separator, `"browser-space-1"`…`"browser-space-9"` (Space 1–9, `Ctrl+1`–`Ctrl+9`) → `("menu://browser", id without "browser-")`.
  - Command `menu_browser_keys(app: AppHandle, on: bool) -> Result<(), String>`: finds `"browser-menu"` in `app.menu()` and sets every item in it enabled or disabled.
- Produces (TS, `api.ts`): `onMenuApp(cb: (id: string) => void): Promise<UnlistenFn>`, `onMenuBrowser(cb: (id: string) => void): Promise<UnlistenFn>`, `menuBrowserKeys(on: boolean): Promise<void>`.

- [ ] **Step 1: Write the failing test** in `app_menu.rs`: replace `tab_items_send_their_events_and_others_send_nothing` with `items_route_to_their_events`: the two tab items as above; `event_for("ws-3") == Some(("menu://app","ws-3"))`; `event_for("palette") == Some(("menu://app","palette"))`; `event_for("browser-space-9") == Some(("menu://browser","space-9"))`; `event_for("browser-back") == Some(("menu://browser","back"))`; tray ids `open, capture, launch, quit, ""` and `"browser-menu"` → `None`.
- [ ] **Step 2: Run** `cargo test --lib app_menu` → FAIL.
- [ ] **Step 3: Implement** the items, `on_event` (emit to `"main"` with the payload), and `menu_browser_keys`. Accelerators use `CmdOrCtrl`, except the space items use `Ctrl`. Add to `COMMANDS`, register in `lib.rs`.
- [ ] **Step 4: Run** `cargo test --lib app_menu && cargo clippy --lib -- -D warnings` → pass. Commit `feat: app and browser shortcuts as menu items`. Then the generated-permission commit, then the grant commit (`main.json`, `MAIN_PERMS`, `cargo test --test privacy_config` passes).
- [ ] **Step 5: Shell uses the menu.** In `Shell.tsx`, delete the `keydown` listener for ⌘1–6/B/K/⇧F/P and route `onMenuApp` ids to the same actions (`switchTo`, `toggleSidebar`, `setPaletteOpen(true)`, `searchNotes`, `setFileOpen(true)`). In the existing `[active]` effect next to `screenWorkspace`, call `menuBrowserKeys(active === "browser")`. Note for the PR: ⌃K, ⌃P, ⌃B and ⌃⇧F stop opening app items (they now go to the terminal), because the menu uses ⌘ only.
- [ ] **Step 6: Verify** — `npx tsc --noEmit` clean; `npx vitest run` all pass. Commit `feat: Shell takes app shortcuts from the menu`.

### Task 4: Pure tab rules

**Files:**
- Create: `src/browser/tabs.ts`, `src/browser/tabs.test.ts`

**Interfaces:**
- Consumes: the `BrowserData` shape (defined in Task 5's `api.ts` additions; define the types here and let `api.ts` import them, so this task stands alone):
  `export interface Space { id: number; name: string; color: SpaceColor }`, `export interface Tab { id: number; space: number; url: string; title: string; seen_ms: number; keep_awake: boolean }`, `export interface BrowserData { spaces: Space[]; tabs: Tab[] }`, `export type SpaceColor = "blue" | "green" | "orange" | "red" | "purple" | "gray"`.
- Produces:
  - `export const SPACE_COLORS: Record<SpaceColor, string>` (hex values from Global Constraints).
  - `activeSpaceId(d: BrowserData): number` — the space of the tab with the largest `seen_ms`; the first space if no tabs.
  - `visibleTabId(d: BrowserData, space: number): number` — the tab with the largest `seen_ms` in that space.
  - `awakeIds(tabs: Tab[], visible: number, recent = 4): Set<number>`.
  - `syncPlan(open: Set<number>, awake: Set<number>, visible: Tab): { close: number[]; open: number | null }` — `close` = open ids not in `awake`; `open` = `visible.id` if it is not open and `visible.url !== ""`, else `null`.
  - `tileLetter(t: Tab): string` — first letter of the host without `www.`, upper case; `""` for an empty tab.
  - `NARROW_PX = 48`.

- [ ] **Step 1: Write failing tests** (`tabs.test.ts`):
  - `awakeIds`: 7 tabs with distinct `seen_ms`, visible = oldest → set is visible + 4 newest; a `keep_awake` tab outside the 4 is included; tabs from two spaces compete for the 4.
  - `syncPlan`: open `{1,2,3}`, awake `{1,2}`, visible tab 4 with URL → `{close:[3], open:4}`; visible already open → `open: null`; visible with `url: ""` → `open: null`.
  - `activeSpaceId` / `visibleTabId` pick the largest `seen_ms`.
  - `tileLetter({url:"https://www.github.com/x"})` = `"G"`; `""` URL → `""`.
- [ ] **Step 2: Run** `npx vitest run src/browser/tabs.test.ts` → FAIL.
- [ ] **Step 3: Implement** the functions in `tabs.ts`.
- [ ] **Step 4: Run** the test → PASS; `npx tsc --noEmit` clean.
- [ ] **Step 5: Commit** `feat: browser tab rules: awake set, open/close plan, tiles`.

### Task 5: Typed wrappers and the tab row

**Files:**
- Modify: `src/lib/api.ts` (browser section)
- Create: `src/browser/TabRow.tsx`
- Modify: `src/styles.css` (browser section)

**Interfaces:**
- Consumes: Task 4 types and helpers.
- Produces:
  - `api.ts`: `browserData()`, `browserSpaceAdd(name, color)`, `browserSpaceRename(id, name)`, `browserSpaceDelete(id)`, `browserTabAdd(space, at, url)`, `browserTabDelete(id)`, `browserTabSeen(id)`, `browserTabKeep(id, keep)` — each `Promise<BrowserData>` — and `browserClose(id): Promise<void>`.
  - `TabRow({ tabs, visible, awake, onPick(id), onClose(id), onNew(), onMenu(id) }: { tabs: Tab[]; visible: number; awake: Set<number>; ... })`. Each tab: tile (letter, or the yellow moon tile when `keep_awake`), title (or "New Tab"), × on hover and on the visible tab, `title` attribute = full title. Right-click calls `onMenu(id)` with `preventDefault`. A `+` button at the end calls `onNew`. A `ResizeObserver` on the row adds class `narrow` to tabs narrower than `NARROW_PX`. Open and close animate `flex-basis` (0.22 s, `var(--ease)`).
  - CSS classes: `.browser-tabs`, `.browser-tab`, `.on`, `.asleep`, `.narrow`, `.browser-tile`, `.browser-tile.kept`.

- [ ] **Step 1:** Add the wrappers. `npx tsc --noEmit` clean.
- [ ] **Step 2:** Build `TabRow` and its CSS, matching the prototype `browser-phase2-v2.html` (29 px row, 11.5 px text, 14 px tile, tabs `flex: 0 1 200px`).
- [ ] **Step 3: Verify** — `npx tsc --noEmit` clean, `npx vitest run` pass. (The row is not on screen until Task 6.)
- [ ] **Step 4: Commit** `feat: browser tab row with sleeping and Keep Awake tiles`.

### Task 6: BrowserView runs many tabs

**Files:**
- Modify: `src/browser/BrowserView.tsx`, `src/shell/tabKeys.ts`, `src/shell/tabKeys.test.ts`, `src/lib/events.ts`
- Then: `src/shell/Shell.tsx` (route the new tab actions)

**Interfaces:**
- Consumes: Tasks 3–5.
- Produces:
  - `TabAction` gains `"browser-new-tab" | "browser-close-tab"`; `tabAction("browser", "new-tab") === "browser-new-tab"`, `tabAction("browser", "close-tab") === "browser-close-tab"`. Shell emits the app events `"browser-new-tab"` / `"browser-close-tab"` (added to `AppEvent`).
  - `BrowserView` state: `data: BrowserData`, `space: number` (active space id), `open: Set<number>` (ids with a webview, in a ref). On mount: `browserData()` → `activeSpaceId` → open only that space's visible tab (if it has a URL).
  - Each visible change: `browserTabSeen(id)` → new data → `syncPlan` → `browserClose` each `close` id, `browserOpen(id, url, rect)` for `open`; place the visible tab's webview, `browserPlace(id, null)` for the previous one. Run these one at a time (a promise chain in a ref), so fast clicks cannot overlap.
  - `browser://page` events patch the matching tab's `url`/`title` in local state.
  - Address field, back, forward and reload act on the visible tab. An empty tab focuses the address field; Enter on an empty tab calls `browserOpen`, else `browserGo`.
  - Menu: `onMenuBrowser` ids `location` (focus the field), `reload`, `back`, `forward`, `space-N` (switch to the N-th space if it exists). These act only while `active`.
  - New tab (`browser-new-tab`, `+`): `browserTabAdd(space, visibleIndex + 1, "")`, make it visible, focus the field. Close (`browser-close-tab`, ×): `browserTabDelete(id)`; the next visible tab is the one to the right, else the left.
  - Today headline (`takePendingUrl`): a new tab after the visible one, with that URL.

- [ ] **Step 1: Write the failing test** in `tabKeys.test.ts`: the two browser cases above, and the existing "returns null" loop no longer includes `"browser"`.
- [ ] **Step 2: Run** `npx vitest run src/shell/tabKeys.test.ts` → FAIL. Implement `tabAction` and the events → PASS. Commit `feat: ⌘T and ⌘W reach the Browser` (`tabKeys.ts`, `tabKeys.test.ts`, `events.ts`, `Shell.tsx`).
- [ ] **Step 3: Rewrite `BrowserView`** as above, with `TabRow` between the toolbar and the page. Remove the fixed `TAB = 1` and its `ponytail:` comment.
- [ ] **Step 4: Verify** — `npx tsc --noEmit` clean, `npx vitest run` pass, then `pnpm tauri dev` and check by hand: open 6 tabs and see only 5 awake (hollow tiles on the others); quit and reopen → tabs come back and only the visible one loads; restart with an empty visible tab → no webview, the field is ready; ⌘T/⌘W/⌘L/⌘R/⌘[/⌘] while a page has focus; ⌘1–⌘6 and ⌘K while a page has focus; ⌘[ still indents in a note.
- [ ] **Step 5: Commit** `feat: Browser runs many tabs; tabs sleep and come back after restart`.

### Task 7: Spaces and the tab menu

**Files:**
- Create: `src/browser/menus.ts`, `src/browser/SpaceBox.tsx`
- Modify: `src/browser/BrowserView.tsx`, `src/styles.css`

**Interfaces:**
- Consumes: Tasks 4–6.
- Produces:
  - `menus.ts`, native menus with `Menu`, `MenuItem`, `CheckMenuItem`, `PredefinedMenuItem` from `@tauri-apps/api/menu`, shown with `menu.popup()`:
    - `spaceMenu(spaces, current, act: (a: {kind:"switch"; id:number} | {kind:"new"} | {kind:"rename"} | {kind:"delete"}) => void)`: one checked item per space with accelerator text `⌃N` (N ≤ 9), separator, "New Space…", "Rename “<name>”…", and "Delete “<name>”…" (only when there are 2 or more spaces).
    - `tabMenu(tab, act: (a: "keep" | "duplicate" | "close" | "close-others") => void)`: "Keep Awake" or "Let It Sleep", "Duplicate Tab", separator, "Close Tab", "Close Other Tabs".
  - `SpaceBox({ mode: "new" | "rename", name, onDone(name, color), onCancel })`: a small box under the toolbar's left side: a name field (focused, Enter = done, Esc = cancel) and, for "new", 6 color dots (`SPACE_COLORS`). While it is open, `BrowserView` hides the page (`browserPlace(visible, null)`), the same as `covered`.
  - Delete asks with `ask("Delete “<name>”? Its N tabs are closed. Logins stay.", { kind: "warning", okLabel: "Delete" })` from `@tauri-apps/plugin-dialog`, then `browserSpaceDelete`; if it was the active space, switch to the first space left.
  - The toolbar's left side gets the space button: color dot (8 px), name, small chevron. Click → `spaceMenu`.
  - Keep Awake toggles `browserTabKeep`; Duplicate = `browserTabAdd(space, index + 1, tab.url)`; Close Other Tabs = `browserTabDelete` for each other tab in the space.

- [ ] **Step 1:** Write `menus.ts`. Check in `pnpm tauri dev` that a popup opens over the page area without hiding it. If `core:default` does not grant the menu calls, stop and report the missing permission (do not widen the capability without a privacy-test change and the owner's OK).
- [ ] **Step 2:** Write `SpaceBox` and wire both menus and the space button into `BrowserView`.
- [ ] **Step 3: Verify** — `npx tsc --noEmit` clean, `npx vitest run` pass; by hand: new space with a color, rename, ⌃1/⌃2 switch, delete the active space (asks, then switches), the Delete item is gone with one space left; Keep Awake shows the yellow tile and the tab never sleeps; Duplicate; Close Other Tabs.
- [ ] **Step 4: Commit** `feat: Browser spaces and the tab right-click menu`.

### Task 8: Owner hand check

- [ ] Open a PR to `dev` with: what changed, the privacy-critical changes in plain language (new `browser.sqlite`, 10 new commands granted to `main` only, page events now write their tab's URL and title), test output, and the hand-check list from Tasks 6 and 7.
- [ ] Ask the owner to do the phase 1 hand check first (spec §7.7), then the phase 2 one.
