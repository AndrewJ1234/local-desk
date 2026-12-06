# Run button in Code: design

Date: 2026-12-06. Status: draft, waiting on owner (questions at the end).

## Intent

The owner runs a project by opening a terminal and typing `pnpm tauri dev`, `cargo run` or a script name by hand. This step adds a Run button to Code: pick a command the project already defines, and it starts in a named terminal tab. Run it again and it restarts in the same tab. (Owner picked "Run button" and rerun = Restart on 2026-11-22.) Live errors (PR #69) are done; a debugger comes later.

## Goals

- A Run button (tiny play icon) in the Code project header opens a menu of the project's commands, read from:
  - `package.json` `scripts`: run with pnpm, yarn or npm, chosen by the lockfile (`pnpm-lock.yaml`, `yarn.lock`, else npm).
  - `Cargo.toml` at the root or one folder down (`src-tauri/`): `cargo run`, `cargo build`, `cargo test` in that folder.
  - `Makefile`: its top-level targets.
  - Top-level `*.sh` files: `./name.sh`.
- Clicking a command opens a terminal tab named after it (e.g. `dev`), in the project folder, and types the command into its shell.
- **Restart:** picking a command whose tab is already open sends Ctrl-C to that tab, then the command again. No second tab.
- A key repeats the last command (see question 1).
- No commands found: the menu says "No scripts found".

## Non-goals

- Debugger, breakpoints, test explorer, task config files (`.vscode/tasks.json`).
- Editing scripts, adding arguments, environment variables.
- Watching the command's output for errors (the terminal shows it).
- Stop button (Ctrl-C in the tab does it; ⌘W closes the tab).

## Anti-goals

- Running anything the owner did not click or key. Nothing runs when a project opens.
- Reading or running in the data folder (invariant 7).

## Constraints

- **Privacy:** Rust reads only those 4 kinds of file, at the project root (and `*/Cargo.toml` one level down), after `validate_project_dir`. It returns names only; the frontend builds the command string from a fixed template per kind. No new network access. The command runs in the owner's own shell, like a command typed by hand.
- **No new dependencies.** `serde_json` (already present) reads `package.json`. Makefile targets: line scan (`^name:`, skipping `.PHONY`, `%` patterns and variables).
- Commits under 5 files each; one PR.

## Design

- Rust `src-tauri/src/run.rs`: `#[tauri::command] run_scripts(root) -> Vec<Script { kind, name, dir }>`. `kind` is `npm | pnpm | yarn | cargo | make | sh`, and `dir` is the folder to run in, relative to root. Has tests: each file type, a broken `package.json` (empty list, no error), and refusing the data folder.
- Frontend `src/code/run.ts`:
  - `commandFor(script)` returns the exact text: `pnpm dev`, `npm run dev`, `cargo run`, `make build`, `./x.sh`. With `dir` set, it is prefixed with `cd src-tauri && `.
  - `runScript(script)` finds the open terminal tab with params `runName === name`. If there is one, it sends `\x03` then the command. Otherwise it opens one with the existing `openPane(..., { kind: "terminal", run, title })` path.
- Button plus menu in the project header, using the existing `PopMenu`.

## Questions for the owner

1. Key for "run last command" (⌘R is Browser → Reload):
   - **A (recommended):** ⌃F5, Cursor/VS Code's "Run Without Debugging". No clash, and you already know it.
   - B: ⌘R in Code only (the menu item switches between Reload and Run by workspace).
   - C: no key; button only.
2. Where the button goes:
   - **A (recommended):** a tiny play icon in the project header, right of the project name. Click opens the menu.
   - B: the status bar.
   - C: both.
3. Tab name:
   - **A (recommended):** the script name (`dev`, `cargo run`).
   - B: "Run: dev".
