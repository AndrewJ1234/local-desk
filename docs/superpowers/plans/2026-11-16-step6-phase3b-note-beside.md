# Browser Phase 3b (Note Beside) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A note editor opens beside the web page; ⌘S saves it when it has focus; the Save box can add the page as a line to that note (tab stays open, with Undo); the saved badge also counts notes that contain the page address.

**Architecture:** The editor core moves out of `src/panes/EditorPane.tsx` into a shared `src/notes/NoteEditor.tsx`, used by both the Notes workspace pane and the new Browser note panel, with a small imperative handle (save, append, remove, has focus). A read-only Rust query on the existing note index finds notes whose thoughts contain a text. Pure TS helpers format the note line and the badge text.

**Tech Stack:** Tauri 2, rusqlite (note index), React/TypeScript, CodeMirror 6, vitest.

**Spec:** `docs/superpowers/specs/2026-11-08-step6-browser-design.md` §2.6, §2.8, §2.9, §2.15 and **§9 (phase 3b addendum; §9 wins)**. Prototype: `.superpowers/brainstorm/18469-1794879150/content/browser-phase3.html`.

## Global Constraints

- Privacy-critical: `src-tauri/src/index/*` (reads the notes index), `capabilities/main.json`, `tests/privacy_config.rs`. The new command is **read-only**; it reads no file outside the index and writes nothing. Explain it in plain language in the PR.
- No new dependencies. No network code.
- New command: `build.rs` `COMMANDS`, `lib.rs` handler, grant in `capabilities/main.json` only, `MAIN_PERMS`; generated permission file in its own `chore:` commit.
- Commits: **fewer than 5 hand-written files each (hard rule)**; each type-checks alone; conventional; trailer `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Cargo from `src-tauri/` with `CARGO_TARGET_DIR=/Users/ganggang/coding_projects/big-app/src-tauri/target`; `rustfmt --edition 2024` only on changed files; clippy: no warnings in touched files.
- UI: `.superpowers/design/apple-DESIGN.md`, app dark tokens, neutral greys, no blue fills, press `scale(.95)`. Match the prototype's note panel (header 34 px with the note name and a chevron; divider 5 px, `col-resize`).
- Note line format: `- [<title>](<url>)` plus ` — <thought>` only when the thought is not blank. Title `[` and `]` are escaped as `\[` `\]`; an empty title uses the URL. A URL containing a space, `(` or `)` is written as `<url>`.
- Panel width: default 360 px, min 240 px, max 60 % of the Browser width. localStorage keys: `browserNoteWidth`, `browserNotePath`, `browserNoteOpen`. Every localStorage read/write is wrapped in try/catch.
- Badge text: folders part as today ("In Rust", "In 2 folders"); notes part "1 note" / "N notes"; joined with " · ".

## Review Focus

1. **The Notes workspace editor must behave exactly as before the refactor** (autosave, ⌘S, "Changed on disk", links, slash menu, daily nav, connections). Existing tests plus a hand check.
2. **⌘S with the note beside focused saves the note and does not open the Save box**; with the page or toolbar focused it opens the Save box (hand check; routing helper tested).
3. **Undo of "Added to <note>" must not delete text the owner typed after the line** — only remove the line when the text at that place is still exactly the line (tested in the pure helper).
4. **A note that is open in both the Notes workspace and beside the page** must not lose edits: both editors already watch `fs://changed`; saving in one reloads the other when it is not dirty, and shows "Changed on disk" when it is (hand check).
5. **An address with `#fragment`** matches notes that contain it without the fragment (tested in Rust).

---

### Task 1: Shared `NoteEditor` (refactor, no behaviour change)

**Files:**
- Create: `src/notes/NoteEditor.tsx`
- Modify: `src/panes/EditorPane.tsx`

**Interfaces:**
- Produces:
  - `export interface Insert { from: number; to: number; text: string }` (the exact text inserted, including any leading newline)
  - `export interface NoteEditorHandle { save(): Promise<void>; append(text: string): Insert; remove(ins: Insert): boolean; hasFocus(): boolean }`
  - `export function NoteEditor(props: { path: string; line?: number; onDirty?(dirty: boolean): void; onOpenNote(path: string): void; onOpenTag(tag: string): void; onReady?(h: NoteEditorHandle | null): void })` — owns: reading the file, the CodeMirror view and all its extensions, autosave for Markdown, ⌘S (`Mod-s`), the `fs://changed` watcher, the "Changed on disk" banner with Reload / Keep mine, the error line, and `jumpToLine`. `append` inserts `text` plus a final newline at the end of the document (adding a newline first when the document is not empty and does not end with one) and returns what it inserted; autosave then saves it. `remove(ins)` deletes `ins.from..ins.to` only when the document text there still equals `ins.text`, and returns whether it did.
  - `EditorPane` keeps: the dockview title/dirty updates (via `onDirty`), `DailyNav`, `Connections`, and the `openPane` calls passed as `onOpenNote`/`onOpenTag`. Its rendered DOM order stays the same (daily nav, banner, error, editor host, connections).

- [ ] **Step 1:** Move the code; no new behaviour. Keep `editorTheme`, `darkHighlight` and `jumpToLine` in `NoteEditor.tsx` (EditorPane no longer needs them).
- [ ] **Step 2: Verify** `npx tsc --noEmit` clean; `npx vitest run` all pass (no test may change). Hand check list for the PR: in Notes, type → saves after 1 s; ⌘S in a code file saves; edit the file outside → "Changed on disk" when dirty, silent reload when clean; `[[link]]` and `#tag` clicks; slash menu; daily ‹ ›; connections under the note.
- [ ] **Step 3: Commit** `refactor: notes editor core moves into a shared NoteEditor`.

### Task 2: Notes that contain an address (read-only Rust query)

**Files:**
- Modify: `src-tauri/src/index/query.rs`, `src-tauri/src/index/commands.rs`, `src-tauri/src/lib.rs`, `src-tauri/build.rs`
- Then: generated `notes_with_text.toml` (own `chore:` commit)
- Then: `capabilities/main.json`, `tests/privacy_config.rs` (own commit)

**Interfaces:**
- Produces:
  - `query.rs`: `pub fn notes_containing(ix: &Index, notes: &Path, text: &str) -> Result<Vec<String>, IndexError>` — absolute paths (same form other queries return) of notes with at least one thought whose body contains `text` (case-sensitive substring, e.g. `instr(body, ?1) > 0` over `thoughts_fts` joined to `thoughts`), sorted by path, distinct. Blank `text` → empty list.
  - Command `notes_with_text(app: AppHandle, text: String) -> Result<Vec<String>, IndexError>` in `commands.rs` using `with_index`. The UI passes the address without its `#fragment`.
  - TS (in Task 3): `notesWithText(text: string): Promise<string[]>` in `api.ts`.

- [ ] **Step 1: Failing tests** in `query.rs` tests (use the module's existing test helpers to index sample notes): a note containing `https://a.com/x` in a line matches `https://a.com/x`; a note containing `https://a.com/x#part` matches `https://a.com/x`; `https://a.com/xyz` in a note also matches `https://a.com/x` (substring — accepted); a note without it does not; blank text → `[]`; two thoughts in one note → the note once.
- [ ] **Step 2: Run** `cargo test --lib index` → FAIL. **Step 3:** implement, register, add to `COMMANDS`. **Step 4:** tests + clippy on touched files pass. Commit `feat: find notes that contain a text, from the note index`. Then the generated-permission commit. Then the grant commit (`main.json`, `MAIN_PERMS`; `cargo test --test privacy_config` passes): `feat: grant notes_with_text to the main window only`.

### Task 3: Pure helpers and wrappers

**Files:**
- Modify: `src/browser/folders.ts`, `src/browser/folders.test.ts`, `src/lib/api.ts`

**Interfaces:**
- Produces:
  - `api.ts`: `notesWithText(text: string): Promise<string[]>`.
  - `folders.ts`:
    - `noteLine(title: string, url: string, thought: string): string` (format in Global Constraints; no trailing newline).
    - `badgeText(fs: Folder[], notes = 0): string` — extends the existing function (existing calls keep working).
    - `SaveRow` gains `{ kind: "note"; path: string; name: string }`; `saveRows(fs, query, note?: { path: string; name: string })` puts the note row first when `note` is given and (blank query or the name contains the query, case-insensitive).
    - `saveKeyTarget(noteFocused: boolean, hasUrl: boolean): "note" | "box" | null` — `"note"` when the note beside has focus, else `"box"` when the visible tab has a URL, else `null`.
- [ ] **Step 1: Failing tests:** `noteLine("A [b]", "https://x.com/a b", "")` = `- [A \[b\]](<https://x.com/a b>)`; with thought `" why "` → `… — why`; empty title uses the URL. `badgeText([], 1)` = `"1 note"`; `badgeText([rust], 2)` = `"In Rust · 2 notes"`. `saveRows` with a note puts it first; a query that does not match the note name drops it. `saveKeyTarget` all four cases.
- [ ] **Step 2–4:** run → FAIL, implement, run → PASS, `npx tsc --noEmit` clean.
- [ ] **Step 5: Commit** `feat: note line, note badge and ⌘S routing rules`.

### Task 4: The note panel

**Files:**
- Create: `src/browser/NoteBeside.tsx`
- Modify: `src/browser/BrowserView.tsx`, `src/search/FileSearch.tsx`, `src/styles.css`

**Interfaces:**
- Consumes: Task 1 `NoteEditor`, `NoteEditorHandle`; `FileSearch`.
- Produces:
  - `FileSearch` gains an optional `filter?: (h: api.FileHit) => boolean` (applied before ranking). Existing callers unchanged.
  - `NoteBeside({ path, width, onWidth, onPick, onOpenNote, onReady })`: the header button shows the note's file name (no `.md`) and a chevron → `onPick()`; the divider drag calls `onWidth(px)` clamped to [240, 60 % of the Browser width]; the body is `<NoteEditor path onOpenNote onOpenTag onReady />` with `onOpenTag` opening the tag timeline in the Notes workspace (same `openPane("notes", { kind: "timeline", subject: "#tag" })` call EditorPane uses).
  - BrowserView: state `noteOpen`, `notePath`, `noteWidth` initialised from localStorage (try/catch) and saved on change; a **Note** toolbar button after Folders (prototype icon; pressed look while open); the panel sits to the right of the page area inside the body row, so the page `ResizeObserver` re-places the webview; with no remembered note, opening the panel shows the picker at once. Picker = an overlay with `<FileSearch filter={(h) => h.root === "notes"} onOpen={...} />`; while it is open the page is hidden (add to `shown`). `onOpenNote` from the editor replaces `notePath`.
  - A ref holds the current `NoteEditorHandle` for Task 5.
- [ ] **Step 1:** FileSearch filter (one commit with the panel is fine if under 5 files).
- [ ] **Step 2:** NoteBeside + wiring + CSS (prototype: header 34 px, `inset 0 -1px 0 var(--border)`, divider 5 px `col-resize` with `inset 1px 0 0 var(--border)`).
- [ ] **Step 3: Verify** tsc clean, vitest pass. Hand checks: open/close the panel; drag the divider (page view follows, limits hold); pick a note; restart → same note and width; `[[link]]` opens beside; the page never draws over the panel.
- [ ] **Step 4: Commit** `feat: Note beside: the notes editor at the right of the page`.

### Task 5: Save to the note beside, ⌘S routing, note badge

**Files:**
- Modify: `src/browser/BrowserView.tsx`, `src/browser/SaveBox.tsx`, `src/browser/menus.ts`

**Interfaces:**
- Consumes: Tasks 2–4.
- Produces:
  - Menu `"save"` event: `saveKeyTarget(noteHandle?.hasFocus() ?? false, url !== "")` → `"note"`: `noteHandle.save()`; `"box"`: toggle the Save box; `null`: nothing.
  - SaveBox: when the panel is open, passes `note = { path, name }` to `saveRows`; shows a "Note beside" section label above it and "keeps the tab" at the right of its row (prototype). Saving a note row calls a new `onSaveNote(thought)`.
  - `onSaveNote`: `const ins = handle.append(noteLine(tab.title, url, thought));` then `await handle.save()`; the box closes; the tab stays; `say("Added to <name>", () => { if (handle.remove(ins)) void handle.save(); })` — Undo removes exactly what `append` inserted, and nothing when the text there changed. Refresh the badge notes.
  - Badge: on visible-URL change (and after a note save) call `notesWithText(sansFragment(url))` (ignore errors → 0 notes); the badge text = `badgeText(folders, notes.length)`; its menu (in `menus.ts`, extend `foldersMenu` with an optional `notes: string[]` list) adds a separator and one item per note "<name> — Open Beside" → open the panel with that note.
- [ ] **Step 1:** Wire ⌘S routing and the note row.
- [ ] **Step 2:** Wire the note badge and its menu items.
- [ ] **Step 3: Verify** tsc clean, vitest pass. Hand checks: with the note focused ⌘S saves the note (no box); on the page ⌘S opens the box with "Note beside" first; ↩ on it adds the line, the tab stays, the toast Undo removes the line; type after the line, then Undo → nothing removed; the badge shows "· 1 note" on a page linked in a note and "Open Beside" opens it.
- [ ] **Step 4: Commit** `feat: save a page into the note beside; ⌘S saves the note; badge counts notes`.

### Task 6: PR and owner hand check

- [ ] Open a PR to `dev`: what changed, the read-only index command in plain language, test output, the refactor note ("Notes editor moved into NoteEditor; no behaviour change"), and the hand checks from Tasks 1, 4 and 5.
