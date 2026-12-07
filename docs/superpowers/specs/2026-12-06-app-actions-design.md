# App actions, command list, CSS split: design

Date: 2026-12-06. Status: approved by the owner in the architecture review (A, B, E). D (Browser controller) is designed after A is merged.

Order, one PR each to `dev`: **A** App action list → **B** command list → Run button (spec `2026-12-06-code-run-design.md`) → **E** CSS split → **D** Browser controller.

## A. One App action list

### Problem

One menu action (e.g. Toggle Terminal) is written by hand in up to 8 places: the item and key in `app_menu.rs`, its route in `event_for`, the Rust test, `onMenuApp` in `api.ts`, the if-chain in `Shell.tsx`, the stub in `shell/actions.ts`, the palette entry in `commands.ts`, and key hints typed as text (`Shell.tsx`, `TerminalActions.tsx`). Ids are plain strings, so a typo or a missing handler fails silently.

### Goals

- `src/actions.json` is the one list of App actions for the File and View menus: `id`, `label`, `key` (Tauri accelerator), `menu` (`file` | `view`), optional `alt_key`; `"separator"` entries allowed. Array order = menu order.
- Rust (`app_menu.rs`) reads it at compile time (`include_str!`) and builds the File/View items from it. Built-in items (Edit, Window, About, Full Screen) stay in Rust. An `alt_key` becomes a hidden item that sends the same id (today's `commands` ⌘⇧P and `toggle-panel` ⌘J).
- **Shape check at build time:** `build.rs` parses `actions.json` into a serde struct with `deny_unknown_fields` and checks: ids unique, keys (and alt keys) unique, `menu` is `file` or `view`. A bad file fails the build.
- TS: one module maps each action id to its handler. Shell supplies its state callbacks (open palette, toggle sidebar, file palette, …) in one register call at mount. `menu://app` and `menu://tab` both dispatch through it; the Shell if-chain goes away (`tabAction` stays as the New/Close Tab handler), and so does the stub `shell` object for these actions.
- **Check:** a vitest asserts the ids in `actions.json` and the handler keys match exactly, both ways.
- The palette lists every App action with its key hint, plus its own palette-only commands (theme, nudge, money log, typed-input ones). Duplicates in `commands.ts` (`toggle-terminal`, `go-to-file`, `search-notes`, `toggle-sidebar`, …) are removed.
- One formatter turns `CmdOrCtrl+Shift+F` into `⌘⇧F`. The palette, tooltips and status bar use it; hand-typed hints for App actions go away.

### Non-goals

- The Browser menu (`menu://browser`, enabled only in the Browser): stays in Rust until D.
- Context menus (tab right-click, space menus) and their display-only hints.
- User-editable keys, keymap presets.
- New keys or behaviour: every key and menu label stays the same.

### Constraints

- No new dependencies (`serde`, `serde_json` already present).
- Not privacy-critical (menu events carry ids only), but `app_menu.rs` tests keep covering routing.
- Commits under 5 files, each type-checks alone.

### Done when

- Menu bar looks and acts as before (hand check: each File/View key, ⌘⇧P, ⌘J).
- `cargo test --lib app_menu`, vitest (new id check), tsc pass.
- Adding an action = one JSON entry + one handler.

## B. One command list for Rust commands

### Problem

Each Rust command name is written in 5 places: `generate_handler!` (lib.rs), `COMMANDS` (build.rs), `allow-*` (capabilities/main.json), `MAIN_PERMS` (privacy_config.rs, a copy of main.json) and `api.ts`.

### Goals

- `capabilities/main.json` is the source of the command list. `build.rs` reads its `allow-*` entries and turns them into `COMMANDS` (`allow-list-dir` → `list_dir`).
- A test checks the `generate_handler!` names and main.json's `allow-*` set match exactly.
- `privacy_config.rs` stops pinning the exact list of app commands. It keeps pinning the non-app permissions (`core:*`, `dialog:*`, `window:*`), and keeps the no-network, no-window-match, no-remote checks.
- Adding a command = lib.rs + main.json + api.ts.

### Constraints

- **Privacy-critical** (capabilities, privacy tests): the PR explains each change line by line.
- No new dependencies.

## E. CSS next to each feature

- Move each `/* ===` section of `src/styles.css` as is into its feature folder (`browser/browser.css`, `today/today.css`, `habits/habits.css`, …). `styles.css` keeps the tokens plus `@import`s in today's order, so the cascade does not change.
- Remove the second `import "./styles.css"` in `App.tsx`.
- **Check:** headless renders of all 6 workspaces in Dark and Pink, before and after, are pixel-identical.

## D. Browser controller (later)

A module outside React owns the webview queue, tabs, private tabs and open webviews, and calls Rust through an adapter; React renders a snapshot; the note panel is its own component. Grill after A is merged (the Browser menu keys may join the action list then).
