# Code errors via language servers: design

Date: 2026-12-04. Status: approved by owner 2026-12-05 (option A).

## Intent

The owner plans and reviews while AI writes the code, often in the terminal beside the editor. Today the Code editor only highlights syntax: to see whether the code it is looking at is broken, the owner has to open Cursor/Zed or run a checker by hand. This step makes the Code editor show errors and warnings live, like Zed, for **Rust, TypeScript (incl. TSX/JS), and Python**. A debugger and run/compile come in later steps.

## Goals

- Red/yellow underlines in Code editor tabs for `.rs`, `.ts/.tsx/.js/.jsx/.mjs/.cjs`, `.py`, updating as the owner types (no save needed).
- Hover an underline: the message. ⌘⇧M (already bound by CodeMirror, same as Cursor) or a click on the status-bar count opens the lint panel (list of problems in the file).
- Rust: full `cargo check` errors (borrow checker etc.) appear after ⌘S; live typing shows rust-analyzer's quick subset. *(Builder call: the client sends `didSave` on save; the package does not do it by itself.)*
- Status bar (Code only): `⊗ 2  ⚠ 5` for the active file, plus `Ln 12, Col 4` and the language name (`Rust`, `TypeScript`, `Python`).
- Uses language servers already installed on the Mac. One missing: the status bar shows `Rust: no language server` with a hover hint naming the install command; nothing else breaks.

## Non-goals (this step)

- Debugger (DAP), run/compile buttons, test runner. (Later steps.)
- Go-to-definition, hover types, autocomplete, rename, format. `@codemirror/lsp-client` makes these cheap later; not turned on now, to keep the step small and reviewable.
- Project-wide problem list (only the open file's problems).
- A language picker (Zed's "Select a language"). The file extension decides.
- Downloading or updating language servers from the app.
- Any language other than the three.

## Anti-goals

- A language server started inside the data folder, or for a note. Notes and the journal must never be read by a code tool.
- The app downloading things on its own (TypeScript's automatic type download is off).
- A slow or crashing language server freezing the editor or the app.

## Constraints

- Privacy invariants (CLAUDE.md). Relevant ones:
  - **Inv. 2 (network from Rust only):** the webview gets no new network access. The editor talks to the server over Tauri IPC; Rust owns the processes. CSP unchanged.
  - **Inv. 7 (outside the data folder):** servers start only for files inside an open code project and never for a path inside the data folder. Enforced in Rust and tested.
  - **New category to note:** language servers are local child processes started automatically, not typed by the owner. They read project source code only. rust-analyzer may run `cargo metadata`, which can fetch crates. That is the same thing `cargo` does in the terminal (vision §6 rule 6 covers owner tools), but it now happens without a command being typed. The PR states this plainly.
- Dependencies: one new frontend package, `@codemirror/lsp-client` (by CodeMirror's author). It brings `marked`, `vscode-languageserver-protocol` and `vscode-jsonrpc` (Microsoft's protocol types). `@codemirror/lint` becomes a direct dependency (already installed under basic setup) to count problems. No new Rust crate: `std::process` and `serde_json`, already present. (The terminal uses `portable_pty`; servers need plain pipes, so this is new, small process code, not reuse.)
- Commits < 5 files each; one PR.

## Approaches (owner picked A)

- **A. Live language servers, CodeMirror's LSP client (picked).** Rust starts the server process and relays raw JSON messages; `@codemirror/lsp-client` in the editor speaks the protocol. Live errors, and later features (definitions, hover) come almost free. Cost: one small package.
- B. Run the checker on save (`cargo check`, `tsc`, `pyright`) and parse output. No packages, but errors only after save, slow for Rust, and a dead end for later features.
- C. Language servers with the whole protocol in Rust, sending only the error lists to the editor. Same result as A but much more Rust code re-doing what the package does.

## Design

### Rust: `src-tauri/src/lsp.rs` (privacy-critical: spawns processes)

- `lsp_start(language, root) -> id`: checks `root` with the existing `validate_project_dir` (paths.rs; refuses the data folder, `/`, home), then looks up the server for `language`:
  - `rust`: `rust-analyzer`
  - `typescript`: `typescript-language-server --stdio`
  - `python`: `pyright-langserver --stdio` (`basedpyright-langserver --stdio` if that is the one installed)

  PATH: resolved once with `$SHELL -l -c 'echo $PATH'` and set on the child too (GUI apps get a short PATH; `typescript-language-server` needs `node`, rust-analyzer needs `cargo`). Starts it with `cwd = root`, stdin/stdout piped, stderr dropped. One server per (language, root); a second `lsp_start` for the same pair returns the same id.
- A reader thread splits stdout on LSP `Content-Length` headers and emits each JSON body as event `lsp://message {id, body}` with `emit_to` the main webview only (not `app.emit`).
- `lsp_send(id, body)`: writes `Content-Length: n\r\n\r\n` plus the body to stdin.
- `lsp_stop(id)`: kills it. All servers are killed when the app quits (like `terminal::kill_all`).
- If the process exits, emit `lsp://exit {id}`.
- Commands are added to `build.rs` COMMANDS and granted only in `capabilities/main.json`.
- Tests: the header framing (split and joined chunks, multi-byte UTF-8 lengths), refusal for a root inside or containing the data folder, server lookup per language.

### Frontend

- `src/code/lsp.ts`: per (language, root), one `LSPClient({ extensions: [serverDiagnostics()] })` whose transport is `lsp_send` + `lsp://message`. Started lazily when the first file of that language opens in a project; stopped when the project closes (hidden projects keep theirs). TypeScript init options: `disableAutomaticTypingAcquisition: true`.
- `NoteEditor` (used for code files too): for a code file in the Code workspace, add `client.plugin(fileUri, languageId)` through a Compartment once the client is ready (start is async; the editor is not rebuilt). `languageId` is passed explicitly: `rust`, `typescript`, `typescriptreact`, `javascript`, `javascriptreact`, `python`. `fileUri` = `file://` + percent-encoded absolute path.
- Same file open in two panes: only the first view gets the plugin (the package refuses two views of one file); the second shows no underlines.
- `root` = the code project the tab belongs to (the existing `TabRoot` context in Shell.tsx, exported).
- Status bar (Code workspace, active editor tab only): problem counts (lint's `forEachDiagnostic`), `Ln, Col`, language name, or `Rust: no language server`. A small store like `noteStats.ts`.

### Errors and edge cases

- Server missing or failing to start: status bar hint; the editor works as today.
- Server crashes: restarted once per session, then status shows `Rust: stopped`. No restart loop.
- The client's start handshake has a 3 s timeout; a slow first start (big Rust project) shows `Rust: starting…` and retries the handshake once.
- File outside any open project (opened by path): no server, no hint.
- Big outputs: messages are relayed as-is; no extra buffering limits beyond the reader's line framing.

## Left to the builder

- Exact status bar markup and styles (match the existing Zed-style bar: tiny, muted, no boxes).
- How PATH is resolved for GUI launch (any of the listed ways, tested).

## Hand check (for the PR)

1. Install: `npm i -g typescript-language-server typescript pyright` (rust-analyzer already present).
2. Open big-app in Code, open `src-tauri/src/settings.rs`, type `let x: u32 = "a";`: red underline within a few seconds, status `⊗ 1`.
3. Same in a `.ts` and a `.py` file.
4. Uninstall nothing, but open a file in a project where pyright is missing (or rename it): hint appears, editor still works.
5. A note in Notes: no server starts (Activity Monitor shows no new language server).
