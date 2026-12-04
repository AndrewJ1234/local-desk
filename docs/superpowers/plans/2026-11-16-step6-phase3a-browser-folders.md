# Browser Phase 3a (Save Box, Folders, Undo, Cleanup) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** ⌘S saves the visible page to a folder of the current space and closes the tab; folders open from a toolbar menu, from a saved badge, and from cards on a new tab; closing, saving and cleanup offer Undo; throwaway tabs are cleaned up.

**Architecture:** `browser.sqlite` v2 adds `folders` and `pages`; `BrowserData` carries them, so every command still returns the full state and the UI shows what Rust stored. Saving is one Rust transaction (create folder if new, insert page, mark folder used, delete tab). Rules (Save-box rows, badge, cleanup) are pure TS functions with tests. Folder and badge menus are native popup menus (`@tauri-apps/api/menu`); the Save box is a DOM popover that hides the page while open.

**Tech Stack:** Tauri 2, rusqlite, React/TypeScript, vitest.

**Spec:** `docs/superpowers/specs/2026-11-08-step6-browser-design.md` §2.3, §2.6–§2.8, §2.11, §3, and **§8 (phase 3a addendum; §8 wins)**. Prototype: `.superpowers/brainstorm/18469-1794879150/content/browser-phase3.html`.

## Global Constraints

- Privacy-critical files: `src-tauri/src/browser/*`, `capabilities/main.json`, `tests/privacy_config.rs`. Explain each change to them in plain language in the PR.
- No new dependencies. No network code. Only `browser/db.rs` opens or writes `browser.sqlite`.
- New commands: `build.rs` `COMMANDS`, `lib.rs` handler, grant in `capabilities/main.json` only, `MAIN_PERMS` in `tests/privacy_config.rs`; generated permission files in their own `chore:` commit.
- Commits: fewer than 5 hand-written files each; each commit type-checks alone; conventional; trailer `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Cargo from `src-tauri/` with `CARGO_TARGET_DIR=/Users/ganggang/coding_projects/big-app/src-tauri/target`. `rustfmt --edition 2024` only on files you change; never `cargo fmt`. Clippy gate: no warnings in touched files (4 known errors exist elsewhere).
- UI: `.superpowers/design/apple-DESIGN.md`, app dark tokens, neutral greys, no blue fills, `scale(.95)` press. Match the prototype.
- Folder names: trimmed, 1–40 characters; errors are plain sentences ("A folder needs a name.", "A folder name can have 40 letters at most.").
- URL comparisons for the badge and duplicates ignore the `#fragment`.
- Cleanup idle time: **1 hour** (3 600 000 ms). Searches: `duckduckgo.com` with a `q` parameter; `google.<tld>` or `www.google.<tld>` at path `/search`; `bing.com` or `www.bing.com` at `/search`. Empty = `""` or `about:blank`. Never clean up the visible tab or a Keep Awake tab. Duplicates are counted within one space; the copy with the largest `seen_ms` stays.
- Undo toast: 6 seconds, one at a time, in a 32 px strip between the tab row and the page.

## Review Focus

1. **Saving the last tab of a space** must leave one empty tab (db rule) and Undo must still restore the saved tab (test in Task 1 for the db side; hand check for Undo).
2. **Undo after the folder was created by the save** must remove that folder too, but must not remove a folder that existed before (Task 5 logic; hand check).
3. **Cleanup must never close the visible tab, a Keep Awake tab, or the most recently seen copy of a duplicate**, and must ignore tabs seen in the last hour (tests in Task 3).
4. **A space with no folders** shows a short empty message on the new tab and an empty Folders menu with a hint, not a blank (Task 6).
5. **Delete Space** removes the space's folders and pages, so the badge never names a folder from a deleted space (test in Task 1).

---

### Task 1: `browser.sqlite` v2: folders and pages

**Files:**
- Modify: `src-tauri/src/browser/db.rs`

**Interfaces:**
- Produces (Rust, `crate::browser::db`):
  - `#[derive(Serialize, Clone, Debug, PartialEq)] pub struct Folder { pub id: u32, pub space: u32, pub name: String, pub used_ms: i64 }` (ordered by `ord`)
  - `#[derive(Serialize, Clone, Debug, PartialEq)] pub struct Page { pub id: u32, pub folder: u32, pub title: String, pub url: String, pub thought: String, pub added_ms: i64 }` (newest first within a folder)
  - `BrowserData` gains `pub folders: Vec<Folder>, pub pages: Vec<Page>`.
  - `pub enum SaveTo { Folder(u32), New(String) }`
  - `impl BrowserDb`: `save_tab(tab: u32, to: SaveTo, thought: &str, now_ms: i64) -> R<u32>` (returns the new page id; one transaction: create folder in the tab's space if `New` (name checked; an existing folder with the same name, case-insensitive, in that space is reused), insert page with the tab's title and url, set the folder's `used_ms = now_ms`, delete the tab with the same "never empty" rule as `delete_tab`); `delete_page(id: u32) -> R<()>`; `rename_folder(id: u32, name: &str) -> R<()>`; `delete_folder(id: u32) -> R<()>` (deletes its pages too). `delete_space` also deletes the space's folders and pages.
  - Errors: saving a tab with an empty URL → `Err("Open a page first.")`; a missing tab → `Err("That tab no longer exists.")`; a folder of another space → `Err("That folder is in another space.")`.

- [ ] **Step 1: Write failing tests:** `user_version_is_2`; `v1_database_upgrades_to_v2_and_keeps_tabs` (create a v1 file with the old SCHEMA string, open, data has the old tabs and empty folders); `save_to_new_folder_creates_it_and_closes_the_tab`; `save_to_existing_folder_by_name_reuses_it` (case-insensitive); `save_marks_the_folder_used`; `saving_the_last_tab_leaves_an_empty_tab`; `saving_an_empty_tab_is_refused`; `saving_to_another_spaces_folder_is_refused`; `pages_are_newest_first`; `delete_page_and_rename_and_delete_folder` (delete removes pages); `delete_space_removes_its_folders_and_pages`; `folder_names_are_checked` (blank and 41 chars refused, trimmed).
- [ ] **Step 2: Run** `cargo test --lib browser::db` → FAIL.
- [ ] **Step 3: Implement** a `SCHEMA_V2` batch (`CREATE TABLE folders(id INTEGER PRIMARY KEY AUTOINCREMENT, space INTEGER NOT NULL, name TEXT NOT NULL, ord INTEGER NOT NULL, used_ms INTEGER NOT NULL DEFAULT 0); CREATE TABLE pages(id INTEGER PRIMARY KEY AUTOINCREMENT, folder INTEGER NOT NULL, title TEXT NOT NULL, url TEXT NOT NULL, thought TEXT NOT NULL DEFAULT '', added_ms INTEGER NOT NULL); CREATE INDEX pages_folder ON pages(folder, added_ms); PRAGMA user_version = 2;`) applied when `version < 2`, after v1, the same way `money/db.rs` chains versions. Generalise the name check so the space and folder messages each name their own thing.
- [ ] **Step 4: Run** the tests → PASS; rustfmt the file.
- [ ] **Step 5: Commit** `feat: browser.sqlite v2 stores folders and saved pages`.

### Task 2: Commands and the ⌘S menu item

**Files:**
- Modify: `src-tauri/src/browser/tabs.rs`, `src-tauri/src/lib.rs`, `src-tauri/build.rs`, `src-tauri/src/app_menu.rs`
- Then: generated `browser_save.toml`, `browser_page_delete.toml`, `browser_folder_rename.toml`, `browser_folder_delete.toml` (own `chore:` commit)
- Then: `capabilities/main.json`, `tests/privacy_config.rs` (own commit)

**Interfaces:**
- Consumes: Task 1.
- Produces (commands, each `-> Result<BrowserData, String>`, `now_ms` from chrono in Rust):
  - `browser_save(app, st, tab: u32, folder: Option<u32>, new_folder: Option<String>, thought: String)` — exactly one of `folder` / `new_folder` must be set, else `Err("Choose a folder.")`. Closes the tab's webview **after** the db lock is released (same pattern as `browser_space_delete`), ignoring a close error.
  - `browser_page_delete(id: u32)`, `browser_folder_rename(id: u32, name: String)`, `browser_folder_delete(id: u32)`.
  - `app_menu.rs`: Browser submenu item `"browser-save"` ("Save to Folder…", `CmdOrCtrl+S`, built disabled like the others) → `event_for` returns `("menu://browser", "save")`.

- [ ] **Step 1: Failing test** in `app_menu.rs` `items_route_to_their_events`: add `assert_eq!(event_for("browser-save"), Some(("menu://browser", "save")));`. Run `cargo test --lib app_menu` → FAIL.
- [ ] **Step 2: Implement** the menu item and the 4 commands; register; add to `COMMANDS`. Run `cargo test --lib browser app_menu` and clippy on touched files → PASS.
- [ ] **Step 3: Commit** `feat: save, page and folder commands; ⌘S in the Browser menu`. Then the generated-permission commit. Then grants in `main.json` and `MAIN_PERMS`; `cargo test --test privacy_config` → PASS; commit `feat: grant folder commands to the main window only`.

### Task 3: Pure rules: Save-box rows, badge, cleanup

**Files:**
- Modify: `src/browser/tabs.ts` (types only), `src/lib/api.ts` (wrappers)
- Create: `src/browser/folders.ts`, `src/browser/folders.test.ts`, `src/browser/cleanup.ts`, `src/browser/cleanup.test.ts`

**Interfaces:**
- Produces:
  - `tabs.ts`: `export interface Folder { id: number; space: number; name: string; used_ms: number }`, `export interface Page { id: number; folder: number; title: string; url: string; thought: string; added_ms: number }`; `BrowserData` gains `folders: Folder[]; pages: Page[]`.
  - `api.ts`: `browserSave(tab: number, folder: number | null, newFolder: string | null, thought: string)`, `browserPageDelete(id)`, `browserFolderRename(id, name)`, `browserFolderDelete(id)` — each `Promise<BrowserData>` (JS keys `tab, folder, newFolder, thought`).
  - `folders.ts`: `sansFragment(url: string): string`; `spaceFolders(d: BrowserData, space: number): Folder[]` (ord order); `foldersWith(d: BrowserData, url: string): Folder[]` (any space, by `sansFragment`); `badgeText(fs: Folder[]): string` (`""`, `"In Rust"`, `"In 2 folders"`); `type SaveRow = { kind: "folder"; folder: Folder } | { kind: "new"; name: string }`; `saveRows(fs: Folder[], query: string): SaveRow[]` (folders sorted by `used_ms` desc, then ord; filtered by case-insensitive substring of the trimmed query; a `new` row last when the trimmed query is non-empty and no folder name equals it case-insensitively).
  - `cleanup.ts`: `isSearch(url: string): boolean`; `throwawayIds(tabs: Tab[], visible: number, now: number, idleMs = 3_600_000): number[]` (ascending).

- [ ] **Step 1: Failing tests.** `folders.test.ts`: fragment ignored in `foldersWith`; badge texts; `saveRows` order by `used_ms`; filter "ru" keeps "Rust"; query "rust" (exact, other case) gives no `new` row; query "Go" gives `[{kind:"new",name:"Go"}]` when nothing matches; blank query lists all with no `new` row. `cleanup.test.ts`: `isSearch` true for `https://www.google.com/search?q=x`, `https://google.co.uk/search?q=x`, `https://duckduckgo.com/?q=x`, `https://www.bing.com/search?q=x`; false for `https://google.com/maps`, `https://duckduckgo.com/about`, `https://notgoogle.com/search?q=x`; `throwawayIds` closes an idle empty tab, an idle `about:blank` tab, an idle search tab and the older idle copy of a duplicate (same URL up to `#`), and keeps: the visible tab even if it is a search, a Keep Awake search tab, a search tab seen 10 minutes ago, the newest copy of a duplicate, and duplicates in different spaces.
- [ ] **Step 2: Run** `npx vitest run src/browser` → FAIL.
- [ ] **Step 3: Implement** the types, wrappers and functions.
- [ ] **Step 4: Run** → PASS; `npx tsc --noEmit` clean (BrowserView still compiles: it does not read the new fields yet).
- [ ] **Step 5: Commit** in two commits (< 5 files each): `feat: folder types and wrappers; Save-box and badge rules` and `feat: cleanup rules for throwaway tabs`.

### Task 4: Undo toast; Undo for closing tabs; cleanup

**Files:**
- Create: `src/browser/Toast.tsx`
- Modify: `src/browser/BrowserView.tsx`, `src/styles.css`

**Interfaces:**
- Consumes: Task 3 `throwawayIds`; existing `run`, `apply`, `dataRef`, `visibleRef`, `browserTabAdd`, `browserTabDelete`.
- Produces:
  - `Toast({ text, onUndo, onDone }: { text: string; onUndo?: () => void; onDone(): void })` — shows text and an "Undo" button (when `onUndo`), calls `onDone` after 6 s or after Undo. In BrowserView: `const [toast, setToast] = useState<{ text: string; undo?: () => void } | null>(null)`; a helper `say(text, undo?)` replaces any current toast. The toast is a 32 px strip between the tab row and the page, shown only while a toast is up; it pushes the page down. (The native page view draws above the DOM, so an overlay at the bottom of the page would be hidden under it.)
  - `reopen(closed: { space: number; at: number; url: string }[])`: in one `run` step, `browserTabAdd` each (ascending `at`) and make the last one visible.
  - `closeTab` and Close Other Tabs call `say("Closed tab" | "Closed N tabs", () => reopen(...))` with their positions before the delete.
  - Cleanup: on first load and every hour (`setInterval`, cleared on unmount), in one `run` step: `throwawayIds(data.tabs, visibleRef.current, Date.now())` → `browserTabDelete` each → `apply`; if any, `say("Closed N throwaway tabs", () => reopen(...))`.

- [ ] **Step 1:** Build `Toast.tsx` and its CSS (strip on `var(--chrome)`, 12.5 px text, Undo button `var(--pressed)`, press `scale(.95)`).
- [ ] **Step 2:** Wire close-Undo, cleanup and `reopen` into BrowserView. The page `ResizeObserver` already follows the page area, so the strip moving the page down re-places the webview.
- [ ] **Step 3: Verify** `npx tsc --noEmit` clean, `npx vitest run` all pass. GUI cannot be run by the worker; list hand checks: close a tab → Undo brings it back at its place; Close Other Tabs → Undo; open a Google search, wait (or temporarily lower idle time in a scratch run — do not commit that) → cleanup toast.
- [ ] **Step 4: Commit** `feat: Undo for closed tabs; hourly cleanup of throwaway tabs`.

### Task 5: The Save box

**Files:**
- Create: `src/browser/SaveBox.tsx`
- Modify: `src/browser/BrowserView.tsx`, `src/styles.css`

**Interfaces:**
- Consumes: Task 3 `saveRows`, `spaceFolders`; Task 2 `browserSave`; Task 4 `say`, `reopen`; menu event `"save"` from `onMenuBrowser`.
- Produces:
  - `SaveBox({ title, folders, onSave, onCancel }: { title: string; folders: Folder[]; onSave(to: { folder: number } | { name: string }, thought: string): Promise<string | null>; onCancel(): void })` — the prototype's box: destination field (placeholder `Save “<title>” to…`), "Folders" section, rows from `saveRows`, ↑/↓ moves the selection, ⇥ toggles to the thought field ("Add a thought (optional)"), ↩ saves the selected row, Esc cancels, click a row saves. `onSave` resolves to an error sentence (shown in the box, box stays open) or `null` (box closes).
  - BrowserView: a ★ "Save" button at the right of the toolbar (tooltip "Save to Folder (⌘S)"), disabled when the visible tab has no URL; the `"save"` menu event opens the box only when the visible tab has a URL. While the box is open the page is hidden (add it to the `shown` condition like the space box).
  - Save handler, in one `run` step: remember `{ space, at, url }` of the visible tab and whether the folder is new; `browserSave(...)`; find the new page id (the page id not in the previous data); `apply` with the next visible tab (right neighbour, else left, like `closeTab`); `say("Saved to <folder>", undo)` where undo = `browserPageDelete(pageId)` → if the folder was created by this save, `browserFolderDelete(folderId)` → `reopen([{ space, at, url }])`.

- [ ] **Step 1:** Build `SaveBox.tsx` + CSS (matches the prototype: 380 px wide, rows 28 px, selected row `rgba(255,255,255,.1)`, footer hints "⇥ thought" and "↩ save · esc cancel").
- [ ] **Step 2:** Wire the button, the menu event and the save handler.
- [ ] **Step 3: Verify** tsc clean, vitest pass. Hand checks: ⌘S on a page → box; type a new name → "New folder “x”" → ↩ → tab closes, toast "Saved to x"; Undo → tab back, folder gone; save to an existing folder → Undo keeps the folder; ⌘S on an empty tab does nothing; ⌘S in a note outside the Browser still saves the note.
- [ ] **Step 4: Commit** `feat: ⌘S Save box saves a page to a folder and closes the tab`.

### Task 6: Folders menu, badge and folder cards

**Files:**
- Create: `src/browser/FolderCards.tsx`
- Modify: `src/browser/menus.ts`, `src/browser/BrowserView.tsx`, `src/styles.css`

**Interfaces:**
- Consumes: Task 3 `spaceFolders`, `foldersWith`, `badgeText`; Task 2 wrappers; existing `addTab`.
- Produces:
  - `menus.ts`: `foldersMenu(folders: Folder[], pages: Page[], act: (a: { kind: "open"; url: string } | { kind: "open-all"; folder: number }) => void)` — one `Submenu` per folder (text `"<name>  <count>"` is not needed; text = name), its pages as items (text = page title, or URL when the title is empty), a separator, "Open All in Tabs". With no folders: one disabled item "No folders yet. Press ⌘S on a page." `cardMenu(target: { kind: "page"; id: number } | { kind: "folder"; id: number }, act)` — page: "Remove from Folder"; folder: "Rename…", "Delete Folder…". Same `ponytail:` note as the other menus (not closed after popup).
  - Toolbar: a "Folders" button after ★ Save → `foldersMenu(spaceFolders(data, space), ...)`.
  - Badge: a small button inside the address field (after the URL, before reload) with `badgeText(foldersWith(data, url))`; hidden when empty; click → `foldersMenu(foldersWith(...), ...)`.
  - `open` → `addTab(url)`; `open-all` → in one `run` step add each page after the visible tab in folder order, make the first one visible.
  - `FolderCards({ folders, pages, onOpen(url), onOpenAll(folder), onMenu(target), renaming, onRename(id, name) })` — shown in the page area when the visible tab is empty (it has no webview): heading "Folders in <space>", a grid of cards (name, count, up to 4 page titles as buttons, "Open All in Tabs"), or "No folders yet. Press ⌘S on a page to save it to one." Right-click a card's name → `cardMenu folder`; right-click a page → `cardMenu page`. Rename shows an input in place of the name (Enter saves, Esc cancels, db error shown under it). Delete asks with `ask("Delete “<name>”? Its N pages are removed.", { kind: "warning", okLabel: "Delete" })` (singular "page is" for 1).

- [ ] **Step 1:** Write `foldersMenu` and `cardMenu`.
- [ ] **Step 2:** Build `FolderCards.tsx` + CSS (prototype: cards `var(--sidebar)` with `inset 0 0 0 1px var(--border)`, 10 px radius, section label 11 px uppercase `var(--faint)`).
- [ ] **Step 3:** Wire the Folders button, the badge and the cards into BrowserView.
- [ ] **Step 4: Verify** tsc clean, vitest pass. Hand checks: Folders menu over a page does not hide it; open a page and Open All; badge appears on a saved page (also with `#section` in the URL) and lists the folders; new tab shows cards; Remove, Rename, Delete on cards; a space with no folders shows the empty text.
- [ ] **Step 5: Commit** `feat: Folders menu, saved badge and folder cards on a new tab` (split into two commits if more than 4 files).

### Task 7: PR and owner hand check

- [ ] Open a PR to `dev`: what changed, privacy-critical changes in plain language (browser.sqlite v2 with folders and saved pages, 4 new commands granted to `main` only, ⌘S menu item), test output, and the hand checks from Tasks 4–6.
