# Run button Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A play icon in the Code project header lists the project's scripts. Clicking one runs it in a terminal tab named after the script, restarting that tab if it is already open. ⌃F5 repeats the last one.

**Architecture:** Rust `run.rs` returns script names. The frontend `src/code/run.ts` builds the command text from a fixed template per kind and opens or restarts the tab. The header button uses the existing `PopMenu`. ⌃F5 is a View-menu action in `src/actions.json`.

**Tech Stack:** Rust (serde_json, already present), React/TS, vitest.

**Spec:** `docs/superpowers/specs/2026-12-06-code-run-design.md` (read the Constraints, Design and Decisions sections)

## Global Constraints

- **Privacy-critical (Task 1):**
  - Rust reads only `package.json`, `Cargo.toml` (root and one folder down), `Makefile` and top-level `*.sh`. It reads them only after `validate_project_dir` (`src-tauri/src/paths.rs:82`), so the data folder is refused.
  - It returns names only. Command text is built only in the frontend, from a fixed template.
  - No network.
- No new dependencies. Lockfiles unchanged.
- A new command takes 3 edits: `generate_handler!` in lib.rs (with a `//` rationale comment), `allow-run-scripts` in `capabilities/main.json`, and `api.ts`. build.rs derives its list from the grants, and `registered_commands_equal_granted_commands` enforces it.
- Nothing runs unless the owner clicks it or presses ⌃F5. Nothing runs when a project opens, and restored tabs never re-run (`spawnedTerminalParams` already strips `run`).
- UI is calm and compact: a tiny icon, no text button, no emoji. Match the header's existing `icon-btn`.
- Commits have fewer than 5 files and type-check alone. Run rustfmt on your own files only. Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

- A `package.json` with no `scripts`, broken JSON, or a non-string script gives an empty or partial list, never an error.
- Script names with spaces or shell metacharacters (`"a;rm -rf ~"` as a script name). Any name that isn't `[A-Za-z0-9:_.-]+` must be dropped in Rust, because the name is typed into a shell.
- Restart targets only the tab for the same project and the same script. Two projects that both have `dev` must not share a tab.
- ⌃F5 with nothing run yet does nothing and doesn't throw.
- A closed run tab is forgotten. Picking the script again opens a new tab instead of writing to a dead pty.

---

### Task 1: Rust `run_scripts`

**Files:** create `src-tauri/src/run.rs`; modify `src-tauri/src/lib.rs`, `src-tauri/capabilities/main.json`, `src/lib/api.ts`

**Interfaces:**
- Produces:
  - `#[tauri::command] run_scripts(state, root: String) -> Result<Vec<Script>, String>`
  - `Script { kind: "npm"|"pnpm"|"yarn"|"cargo"|"make"|"sh", name: String, dir: String }`, serde camelCase. `dir` is `""` or one folder name such as `"src-tauri"`.
  - Cargo yields 3 entries per manifest: `run`, `build`, `test`.
  - TS: `export type Script = {...}` and `export const runScripts = (root: string) => invoke<Script[]>("run_scripts", { root })`.
- Validate `root` the way the other project commands do: find an existing caller of `validate_project_dir` (e.g. `set_project_dir`, `list_dir`) and reuse its home and data-folder lookup.
- Keep a pure `fn scan(root: &Path) -> Vec<Script>` so the tests can call it without State.

- [ ] Write the tests in `run.rs` (tempdir; check how existing tests make temp dirs and reuse that):
  - `package_json_scripts_use_lockfile_runner`: with `pnpm-lock.yaml`, kind is pnpm; with `yarn.lock`, yarn; with neither, npm.
  - `broken_package_json_is_empty`
  - `cargo_root_and_one_level_down`: `dir` is `""` and `"src-tauri"`.
  - `makefile_targets_skip_phony_patterns_vars`
  - `top_level_sh_only`
  - `unsafe_names_dropped` (a `;` or a space in the name)
  - `refuses_data_folder`: call the command-level validation with root = the data folder; it must return an error.
- [ ] Run `cargo test --lib run::` and confirm the tests fail.
- [ ] Implement it. Register the command with a `// Run button: script names from package.json/Cargo.toml/Makefile/*.sh in the project; names only, no network.` comment. Add the grant and the api.ts entries.
- [ ] Run `cargo test --lib` and `cargo test --test privacy_config` (must pass), then `pnpm exec tsc --noEmit`. Commit `feat: list a project's runnable scripts`.

### Task 2: `src/code/run.ts`, the command text and the tab

**Files:** create `src/code/run.ts` and `src/code/run.test.ts`; modify `src/panes/TerminalPane.tsx` and `src/shell/panes.ts` (only if a param is needed)

**Interfaces:**
- Consumes: `Script` and `runScripts` from Task 1; `api.termWrite(id, data)`. A terminal's pty id is known in `TerminalPane` (`info.id`, see line ~132).
- Produces:
  - `commandFor(s: Script): string`. Examples: `pnpm dev`, `yarn dev`, `npm run dev`, `cargo run`, `make build`, `./x.sh`. `dir` is not part of the text: the tab opens in `root/dir` and the bare command is typed, so a restart works.
  - `runScript(root: string, s: Script): void`
  - `runLast(): void`
- Live run tabs: a module-level `Map<string, number>` keyed by `` `${root}\0${commandFor(s)}` ``, mapping to the pty id. `TerminalPane` registers its pty id when its params carry `runKey`, and unregisters on dispose or exit. Add `runKey?: string` to the terminal `PaneParams`.
- `runScript`:
  - If the key is live: `termWrite(id, "\x03")`, then `termWrite(id, cmd + "\r")`, and focus that panel if easy.
  - Otherwise: open a terminal in the Code workspace through the existing open-terminal path, with `cwd: root`, `run: cmd`, `title: s.kind === "cargo" ? "cargo " + s.name : s.name`, and `runKey`.
  - Either way, remember `{root, s}` as last.
- `runLast`: does nothing when there is no last run.

- [ ] Write failing tests first (mock `api`):
  - commandFor for every kind and the dir prefix;
  - runScript opens a tab the first time;
  - with the key registered it sends `\x03` then the command, and opens no tab;
  - the same script name in two roots uses two keys;
  - after the key is unregistered it opens a new tab;
  - runLast with nothing run is a no-op.
- [ ] Implement it. Then run `pnpm vitest run` and `pnpm exec tsc --noEmit`, and commit `feat: run a script in a named terminal tab, restart if open`.

### Task 3: header button and ⌃F5

**Files:** `src/sidebars/CodeSidebar.tsx`, `src/actions.json`, `src/shell/appActionHandlers.ts` (+ its test, if the id-parity test needs it)

- [ ] Add `{ "id": "run-last", "label": "Run Last Command", "key": "Ctrl+F5", "menu": "view" }` to actions.json, placed after `new-ai-terminal`. Its handler is `runLast()`. Confirm `keyLabel("Ctrl+F5")` gives `⌃F5`; add an F-key case to keyLabel only if it fails.
- [ ] In the CodeSidebar header, right after the project button, add an `icon-btn` with `aria-label="Run"` and `title="Run… (⌃F5 repeats)"` and a tiny play icon. Reuse `Icon` if it has a play glyph; otherwise use an inline 16-viewBox SVG triangle like the chevron.
- [ ] On click, call `runScripts(current.path)`, then open `PopMenu` with one item per script, labelled `commandFor(s)`. With no scripts, show one disabled item "No scripts found" (check how PopMenu items express disabled; if they can't, use a no-op item).
- [ ] Run `pnpm vitest run`, `pnpm exec tsc --noEmit` and `cargo test --lib`; app_menu reads actions.json, so its order test may need the new id. Commit `feat: Run button in the Code header, ⌃F5 runs the last one`.

### Task 4: verify and PR

- [ ] Run `git fetch` and merge `origin/dev`. Run all checks. Render the header and menu headlessly if feasible, or skip that and say so in the PR. Open the PR to dev and check that it's mergeable.
