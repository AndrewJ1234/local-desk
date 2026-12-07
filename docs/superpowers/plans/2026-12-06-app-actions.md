# App action list Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One file, `src/actions.json`, defines every File/View menu action (id, label, key). Rust builds the menu from it, TS dispatches it through one tested handler map, and the palette and key hints read it.

**Architecture:** `src/actions.json` is read by Rust (`include_str!` + serde, shape-checked in `build.rs`) and by TS (`resolveJsonModule`). Every File/View item sends `("menu://app", id)`. TS `appActionHandlers(ctx)` returns one handler per id. Shell passes its state callbacks as `ctx` and registers the map. The Browser menu is not touched.

**Tech Stack:** Tauri 2 (Rust 1.95, serde, serde_json), React + TS, vitest.

**Spec:** `docs/superpowers/specs/2026-12-06-app-actions-design.md` (section A)

## Global Constraints

- No new crates or packages. `serde` and `serde_json` are added to `[build-dependencies]` only; they are already in the lockfile.
- Every menu label, key and behaviour stays the same. The Browser menu (`menu://browser`, `browser-*` ids, `menu_browser_keys`) is not changed.
- Each commit has fewer than 5 files and type-checks alone (`pnpm exec tsc --noEmit`; `cargo check` in `src-tauri`).
- Run `rustfmt` on the files you edit only. Never run `cargo fmt`.
- Conventional commits, ending with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Spec deviation (Tauri menu items cannot be hidden): the second keys stay **visible** items as they are today ("Show All Commands" ⌘⇧P, "Toggle Panel" ⌘J). They are entries with `same_as: "<id>"` instead of an `alt_key` field.

## Review Focus

1. ⌘W on an editor with unsaved changes still asks first (`closeAsking`), in Code and Notes → handler test in Task 2 (`close-tab` in `code` calls `ctx.closeActive`).
2. ⌘⇧P and ⌘J still do the same as ⌘K and ⌃` → Rust test in Task 3 (`event_for("commands") == ("menu://app","palette")`).
3. Tray ids (`open`, `capture`, `launch`, `quit`) never reach the main webview → existing assertion kept in Task 3. Task 1's check also rejects an action id that clashes with them.
4. ⌘⇧F means Code search in Code and Notes search elsewhere → handler test in Task 2.
5. ⌘⇧E in Notes stays in Notes, ⌃⇧G goes to Code → handler test in Task 2.

---

### Task 1: actions.json and its build-time shape check

**Files:**
- Create: `src/actions.json`
- Create: `src-tauri/src/app_actions.rs`
- Modify: `src-tauri/build.rs`, `src-tauri/Cargo.toml` (`[build-dependencies]`: `serde = { version = "1", features = ["derive"] }`, `serde_json = "1"`)
- Modify: `src-tauri/src/lib.rs` (`pub mod app_actions;`)

**Interfaces:**
- Produces (Rust, `app_actions.rs`):
  - `#[derive(Deserialize)] #[serde(untagged)] pub enum Entry { Separator(String), Action(Action) }`
  - `#[derive(Deserialize)] #[serde(deny_unknown_fields)] pub struct Action { pub id: String, pub label: String, pub key: String, pub menu: Menu, #[serde(default)] pub same_as: Option<String> }`
  - `#[derive(Deserialize, PartialEq)] #[serde(rename_all = "lowercase")] pub enum Menu { File, View }`
  - `pub const SOURCE: &str = include_str!("../../src/actions.json");`
  - `pub fn parse(src: &str) -> Result<Vec<Entry>, String>` (serde, then `check`)
  - `pub fn check(entries: &[Entry]) -> Result<(), String>`
- `build.rs` uses it via `#[path = "src/app_actions.rs"] mod app_actions;`, calls `app_actions::parse(app_actions::SOURCE)`, panics with the error, and prints `cargo:rerun-if-changed=../src/actions.json`.

`src/actions.json` content, in this order (copy every label and key from `app_menu.rs`):
- file: `new-tab` "New Tab" `CmdOrCtrl+T`, `close-tab` "Close Tab" `CmdOrCtrl+W`
- view: `ws-1`..`ws-6` "Browser","Today","Code","Notes","Habits","Finance" `CmdOrCtrl+1..6`, `"separator"`, `palette` "Command Palette" `CmdOrCtrl+K`, `commands` "Show All Commands" `CmdOrCtrl+Shift+P` `same_as: "palette"`, `go-to-file` "Go to File" `CmdOrCtrl+P`, `sidebar` "Toggle Sidebar" `CmdOrCtrl+B`, `show-files` "Files" `CmdOrCtrl+Shift+E`, `show-git` "Git" `Ctrl+Shift+G`, `toggle-terminal` "Toggle Terminal" ``Ctrl+` ``, `toggle-panel` "Toggle Panel" `CmdOrCtrl+J` `same_as: "toggle-terminal"`, `new-ai-terminal` "New AI Terminal" `CmdOrCtrl+Shift+R`, `next-tab` "Next Tab" `CmdOrCtrl+Shift+]`, `prev-tab` "Previous Tab" `CmdOrCtrl+Shift+[`, `search-notes` "Search Text" `CmdOrCtrl+Shift+F`

- [ ] **Step 1: Write failing tests** in `app_actions.rs` `#[cfg(test)]`:
  - `real_file_is_valid`: `parse(SOURCE).is_ok()`, and it holds 20 actions.
  - `rejects_bad_files`: `parse` returns `Err` for each of: duplicate id; duplicate key; a `same_as` naming an unknown id; a `same_as` naming an entry that has its own `same_as`; an id starting with `browser-`; an id in `["open","capture","launch","quit"]`; a separator string other than `"separator"`; an unknown field (`"keys": ...`); `"menu": "edit"`.
- [ ] **Step 2:** `cd src-tauri && cargo test --lib app_actions` → FAIL (not implemented).
- [ ] **Step 3:** Implement `parse` / `check` and the build.rs call.
- [ ] **Step 4:** `cargo test --lib app_actions` → PASS. Add a duplicate id to `actions.json` and run `cargo check`: the build fails with the message. Undo it.
- [ ] **Step 5:** Two commits (under 5 files each): `feat: actions.json lists the File and View menu actions` (actions.json, app_actions.rs, lib.rs), then `chore: reject a malformed actions.json at compile time` (build.rs, Cargo.toml, Cargo.lock if it changed).

### Task 2: TS action list, key labels and the handler map

**Files:**
- Create: `src/shell/appActions.ts`, `src/shell/appActions.test.ts`
- Create: `src/shell/appActionHandlers.ts`, `src/shell/appActionHandlers.test.ts`

**Interfaces:**
- Produces (`appActions.ts`):
  - `export interface AppAction { id: string; label: string; key: string; menu: "file" | "view"; same_as?: string }`
  - `export const APP_ACTIONS: AppAction[]` (the JSON without separators)
  - `export function keyLabel(accel: string): string` (`Ctrl`→`⌃`, `Alt`→`⌥`, `Shift`→`⇧`, `CmdOrCtrl`/`Cmd`→`⌘`, in the order ⌃⌥⇧⌘, then the key)
  - `export function keyFor(id: string): string` (the `keyLabel` of that action's key; throws for an unknown id)
  - `export function registerAppActions(h: Record<string, () => void>): void` and `export function runAppAction(id: string): void` (an unknown id or an unregistered map does nothing). `same_as` ids are not in the map: the Rust side sends the target id.
- Produces (`appActionHandlers.ts`):
  - `export interface ShellCtx { activeWorkspace(): WorkspaceId; switchTo(ws: WorkspaceId): void; toggleSidebar(): void; openPalette(): void; openFilePalette(): void; searchNotes(): void; searchCode(): void; toggleTerminal(): void; showPanel(ws: "code" | "notes", panel: SidebarPanel): void; closeActive(): void }`
  - `export function appActionHandlers(ctx: ShellCtx): Record<string, () => void>`. Move the bodies from `Shell.tsx`'s `onMenuApp` if-chain (lines ~587–609) and `onMenuTab` switch (~555–573) here. `new-tab`/`close-tab` use `tabAction(ctx.activeWorkspace(), id)`, `close-active` → `ctx.closeActive()`, `new-terminal`/`new-blank-tab` → `openPane`, browser cases → `emit`. `new-ai-terminal` → `ctx.switchTo("code")`, then `getSettings` and `openPane(... run: s.ai_command)`. `next-tab`/`prev-tab` → `cycleTab(workspaceApi(ctx.activeWorkspace()), ±1)`.
- Move `export type MenuItemId = "new-tab" | "close-tab"` from `api.ts` into `tabKeys.ts` in Task 3 (where `onMenuTab` goes away), not here.

- [ ] **Step 1: Write failing tests**
  - `appActions.test.ts`: `keyLabel("CmdOrCtrl+Shift+F") === "⌘⇧F"`, `keyLabel("Ctrl+`") === "⌃`"`, `keyLabel("Ctrl+Shift+G") === "⌃⇧G"`, `keyLabel("CmdOrCtrl+Shift+]") === "⌘⇧]"`, `keyLabel("CmdOrCtrl+1") === "⌘1"`; `keyFor("toggle-terminal") === "⌃`"`; `APP_ACTIONS.length === 20`; `runAppAction("x")` with nothing registered does not throw.
  - `appActionHandlers.test.ts` (ctx = `vi.fn()` fakes; mock `../lib/api`, `./panes`, `../lib/events`):
    - **id check:** `Object.keys(appActionHandlers(ctx)).sort()` equals the ids of `APP_ACTIONS` without `same_as`, sorted.
    - `ws-3` → `switchTo("code")` (`WORKSPACES[2].id`).
    - `search-notes` with active `code` → `searchCode`; with `notes` → `searchNotes`.
    - `show-files` with active `notes` → `switchTo("notes")` + `showPanel("notes","files")`; `show-git` with `notes` → `showPanel("code","git")`.
    - `close-tab` with active `code` → `closeActive`; with `browser` → `emit("browser-close-tab")`; with `today` → nothing.
    - `palette` → `openPalette`.
- [ ] **Step 2:** `pnpm vitest run src/shell/appAction` → FAIL.
- [ ] **Step 3:** Implement both modules.
- [ ] **Step 4:** `pnpm vitest run src/shell/appAction` → PASS; `pnpm exec tsc --noEmit` → clean.
- [ ] **Step 5:** Commit `feat: one handler map for the File and View menu actions`.

### Task 3: wire the menu to the list

**Files:**
- Modify: `src-tauri/src/app_menu.rs`, `src/shell/Shell.tsx`, `src/lib/api.ts`, `src/shell/tabKeys.ts`

**Interfaces:**
- Consumes: `app_actions::{parse, SOURCE, Entry, Action, Menu}` (Task 1); `appActionHandlers`, `registerAppActions`, `runAppAction` (Task 2).
- `app_menu.rs`: `static ACTIONS: LazyLock<Vec<Entry>> = LazyLock::new(|| app_actions::parse(app_actions::SOURCE).expect("checked in build.rs"))`. `event_for(id)`: an action with that id → `Some(("menu://app", same_as.unwrap_or(id)))`. The `browser-*` arm is unchanged, and anything else → `None`. `build`: the File and View submenus come from `ACTIONS` in order (`Separator` → `sep()`). Keep the non-mac `quit` in File and `fullscreen` at the end of View.
- `api.ts`: remove `onMenuTab` and `MenuItemId` (the type moves to `tabKeys.ts`). Update the `onMenuApp` doc comment to say it carries every id in `src/actions.json`.
- `Shell.tsx`: delete the `onMenuTab` and `onMenuApp` effects. Add one effect that calls `registerAppActions(appActionHandlers(ctx))` with `ctx` built from Shell's existing functions (`switchTo`, `toggleSidebar`, `setPaletteOpen(true)`, `setFileOpen(true)`, `searchNotes`, `searchCode`, `shell.toggleTerminal`, `showPanel`, `closeAsking` on `workspaceApi(ws)?.activePanel`, `activeRef.current`), then `onMenuApp(runAppAction)` with the same disposed/off pattern.

- [ ] **Step 1: Update the Rust test** `items_route_to_their_events`: `event_for("new-tab") == Some(("menu://app","new-tab"))`, the same for `close-tab`. Keep every other assertion, including the tray-id `None` loop.
- [ ] **Step 2:** `cargo test --lib app_menu` → FAIL on new-tab.
- [ ] **Step 3:** Implement the Rust, `api.ts`, `tabKeys.ts` and `Shell.tsx` changes.
- [ ] **Step 4:** `cargo test --lib app_menu app_actions` → PASS; `pnpm exec tsc --noEmit` clean; `pnpm vitest run` all pass (including the existing `tabKeys` tests).
- [ ] **Step 5:** Commit `refactor: menu bar built from actions.json, one dispatch in Shell`.

### Task 4: palette and key hints read the list

**Files:**
- Modify: `src/palette/Palette.tsx`, `src/palette/commands.ts`, `src/shell/TerminalActions.tsx`, `src/shell/Shell.tsx`

**Interfaces:**
- Consumes: `APP_ACTIONS`, `keyFor`, `keyLabel`, `runAppAction` (Task 2).
- `Palette.tsx`: a "Commands" group renders `APP_ACTIONS` without `same_as` and without `palette` (label + right-aligned `<kbd>` with `keyLabel(a.key)`, the existing `kbd` style), then `COMMANDS`. Selecting an action closes the palette, then `runAppAction(a.id)`.
- `commands.ts`: remove the entries the list now covers: `toggle-terminal`, `go-to-file`, `toggle-sidebar`, `open-today`. Keep `search-notes` and `search-code` (they are not context-dependent like ⌘⇧F).
- `TerminalActions.tsx` and `Shell.tsx`: replace the typed `⌃`` / `⌘⇧R` hint text with `keyFor("toggle-terminal")` / `keyFor("new-ai-terminal")`. Leave `⌘⇧M` (it is not a menu action).
- Remove members of `ShellActions` in `src/shell/actions.ts` that this leaves unused, if any (grep before removing). That could be a 5th file; if so, commit it separately.

- [ ] **Step 1:** Add a test to `appActions.test.ts`: `keyFor("new-ai-terminal") === "⌘⇧R"`. Run it: it passes already (a guard for the hint text).
- [ ] **Step 2:** Implement. `pnpm exec tsc --noEmit` clean; `pnpm vitest run` all pass.
- [ ] **Step 3:** Headless render of the palette (`.superpowers/render/` pattern, a fake `get_settings` etc., Vite on :1430 via `scripts/render-vite.mjs`). Open ⌘K and screenshot: the actions show with key hints, and there are no duplicate rows.
- [ ] **Step 4:** Commit `feat: palette lists menu actions with their keys`.

### Task 5: PR

- [ ] `git fetch origin && git merge origin/dev`. Run `cargo test --lib`, `pnpm vitest run` and `pnpm exec tsc --noEmit`.
- [ ] Push. Open a PR to `dev` (plain language: what, why, evidence). Add a hand-check list: each File/View key (⌘T, ⌘W with an unsaved file, ⌘1–6, ⌘K, ⌘⇧P, ⌘P, ⌘B, ⌘⇧E, ⌃⇧G, ⌃`, ⌘J, ⌘⇧R, ⌘⇧], ⌘⇧[, ⌘⇧F in Code and in Notes), the Browser keys still only in the Browser, and the palette rows. Confirm `gh pr view --json mergeable`.
