# Notes Table Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A read-only "Table" tab in the Notes dock that lists every note as a row, with its frontmatter properties as columns. The table can be sorted and filtered.

**Architecture:**
- **Rust:** a new command `notes_table` reuses `list_notes_in` (the existing walk, which skips symlinks). It reads at most the first 64 KiB of each note and parses the leading frontmatter into ordered `(key, display value)` pairs.
- **TS:** pure functions in `src/notes/table/tableModel.ts` decide columns, filtering and sorting. `TablePane.tsx` renders them as a new singleton pane kind `table`.

**Tech Stack:** Rust (std only, no new crates), React/TS, dockview, vitest, cargo test.

**Spec:** `docs/superpowers/specs/2026-12-07-notes-table-design.md` (mockup option A: `2026-12-07-notes-table-mockup.html`)

## Global Constraints
- **No new dependencies.** No writes to notes. No network.
- Read at most **64 KiB** per note. Frontmatter counts only if line 1 is exactly `---`. It ends at the next line that is exactly `---`; CRLF is accepted. If it is not closed inside the read, the note has no properties.
- At most **8** property columns: the most-used keys across all notes, ties broken by first appearance in path order. Keys match **case-insensitively**, and the label uses the spelling seen first.
- **Default sort:** Edited, newest first. **Empty values sort last**, in both directions. Compare with `localeCompare(b, undefined, { numeric: true, sensitivity: "base" })`.
- **Copy (exact):**
  - tab title `Table`;
  - palette label `Notes: Open Table`;
  - folder options `All folders` and `(top level)`;
  - status option `Any`;
  - filter placeholder `Filter…`;
  - count `N notes` (`1 note`);
  - empty cell `—`;
  - headers `Name` and `Edited`.
- **Look:** mockup option A. Neutral grey selection (no blue fill), existing sidebar/`.file-row` tokens, works in every theme including Pink.
- **Commits:** each under 5 files, and each type-checks alone (`npx tsc --noEmit`, `cargo check`).

## Review Focus
1. **Odd frontmatter:** CRLF endings, a value containing `:` (`time: 10:30`), a quoted value, or a nested map. The parse never fails; the value is trimmed raw text. Covered by Task 1 tests.
2. **Unreadable or non-UTF-8 file:** the row still appears with empty properties, and the table still loads. Covered by Task 1.
3. **Empty notes folder, or no note has `status`:** the count reads `0 notes`, only the Name and Edited columns show, and there is no status dropdown. Covered by Task 2 and the Task 3 render check.
4. **The filter removes the selected row:** the selection clamps to the visible rows, and Enter with zero rows does nothing. Covered by Task 2's `clampIndex`.
5. **`Status` and `status` across notes:** one column, and the status filter matches either. Covered by Task 2.

---

### Task 1: Rust `notes_table` command

**Files:**
- Create: `src-tauri/src/notes_table.rs` (parser, walk, tests)
- Modify: `src-tauri/src/lib.rs` (add `pub mod notes_table;`, and register `notes_table::notes_table` next to `notes::list_notes`)
- Modify: `src-tauri/capabilities/main.json` (add `"allow-notes-table"` next to `"allow-list-notes"`)

**Interfaces:**
- Consumes: `crate::notes::list_notes_in(&Path) -> Result<Vec<NoteMeta>, PathError>`, `crate::paths::notes_dir`, `state.guard()?.check(&notes_dir())?` (the same pattern as `notes::list_notes`).
- Produces:
  - `#[derive(Serialize)] pub struct TableRow { pub path: String, pub rel: String, pub folder: String, pub modified_ms: u64, pub props: Vec<(String, String)> }`
    - `folder` is `rel` without its last `/segment`, or `""` at the top level.
    - `props` serialize as `[[key, value], …]` in file order.
  - `pub fn parse_frontmatter(text: &str) -> Vec<(String, String)>`
  - `pub fn notes_table_in(notes: &Path) -> Result<Vec<TableRow>, PathError>`
  - `#[tauri::command] pub fn notes_table(state: State<AppState>) -> Result<Vec<TableRow>, PathError>`

**Parser rules (not decided by the signature):**
- `key: value` gives a scalar. Split on the **first** `:`, trim both sides, and strip one pair of matching surrounding `"` or `'`.
- `key: [a, b]` gives the items trimmed, unquoted and joined `", "`.
- `key:` with an empty value takes the following lines that are indented or start with `- `:
  - if every such line is `- item`, the value is the items joined `", "`;
  - otherwise it is those lines trimmed and joined with `" "` (raw).
- Lines without a `key:` (comments, blanks) are skipped. A duplicate key keeps the first.

- [ ] **Step 1: Write failing tests** in `notes_table.rs` `mod tests`:
```rust
#[test] fn parses_scalars_lists_and_raw() {
    let t = "---\r\nstatus: \"active\"\r\ntime: 10:30\r\ntags: [a, 'b']\r\nppl:\r\n  - Ann\r\n  - Bo\r\nmeta:\r\n  x: 1\r\n---\r\nbody";
    assert_eq!(parse_frontmatter(t), vec![
        ("status".into(), "active".into()), ("time".into(), "10:30".into()),
        ("tags".into(), "a, b".into()), ("ppl".into(), "Ann, Bo".into()), ("meta".into(), "x: 1".into())]);
}
#[test] fn no_frontmatter_unless_line_one_and_closed() {
    assert!(parse_frontmatter("hi\n---\na: 1\n---").is_empty());
    assert!(parse_frontmatter("---\na: 1\nnever closed").is_empty());
}
#[test] fn table_rows_stay_inside_notes_and_skip_symlinks() {
    // tempdir: notes/a.md ("---\nstatus: x\n---"), notes/sub/b.md (no fm), notes/bad.md (bytes [0xff,0xfe]),
    // outside/secret.md; symlink notes/link.md -> outside/secret.md; symlink notes/dir -> outside/
    // assert rels sorted == ["a.md", "bad.md", "sub/b.md"]; a.props == [("status","x")]; b.folder == "sub", a.folder == "";
    // bad.md present with empty props; nothing whose path starts with outside/.
}
#[test] fn reads_only_first_64_kib() {
    // note = "---\n" + "x".repeat(70*1024) + "\n---" → props empty
}
```
- [ ] **Step 2:** `cd src-tauri && cargo test notes_table`. Expect FAIL to compile (module missing).
- [ ] **Step 3:** Implement. Read with `File::open(&p)?.take(64 * 1024).read_to_end(..)`, then `String::from_utf8_lossy`. A read error gives empty `props` for that row; the table does not fail. Sort the rows by `rel`. Add the lib.rs registration and the capability grant.
- [ ] **Step 4:** `cargo test notes_table && cargo test --test privacy_config`. Expect PASS. The privacy test checks that the registered commands equal the granted ones.
- [ ] **Step 5:** Commit `feat: notes_table command reads note frontmatter` (3 files).

### Task 2: Table model (pure TS)

**Files:**
- Create: `src/notes/table/tableModel.ts`, `src/notes/table/tableModel.test.ts`
- Modify: `src/lib/api.ts`: add `export interface TableRow { path: string; rel: string; folder: string; modified_ms: number; props: [string, string][] }` and `export const notesTable = () => invoke<TableRow[]>("notes_table");`

**Interfaces:**
- Produces (all exported from `tableModel.ts`):
  - `type Column = { key: string; label: string }`. `key` is lower-cased.
  - `columns(rows: TableRow[], max = 8): Column[]`
  - `cell(row: TableRow, key: string): string`: a case-insensitive lookup; `""` if missing.
  - `noteName(row: TableRow): string`: the basename of `rel` without `.md`.
  - `folders(rows: TableRow[]): string[]`: distinct folders, with `""` first and the rest sorted.
  - `statusValues(rows: TableRow[]): string[] | null`: distinct non-empty `status` values sorted, or `null` if no row has the key.
  - `type View = { folder: string | null; status: string | null; text: string; sort: { key: string; desc: boolean } }`. `folder` null means all; `""` means top level. Sort keys are `"name"`, `"edited"` or a column key.
  - `const DEFAULT_VIEW: View`: `{ folder: null, status: null, text: "", sort: { key: "edited", desc: true } }`
  - `applyView(rows: TableRow[], cols: Column[], v: View): TableRow[]`: filter, then sort.
  - `nextSort(cur: View["sort"], key: string): View["sort"]`: the same key flips `desc`; a new key starts ascending, except `edited`, which starts descending.
  - `clampIndex(i: number, len: number): number`: `-1` when `len === 0`.

- [ ] **Step 1: Write failing tests** in `tableModel.test.ts`, with rows built by a tiny `row(rel, modified_ms, props)` helper:
  - `columns` ranks by count, breaks ties by first appearance, merges `Status`/`status` with label `"Status"` when that spelling is seen first, and caps at 8.
  - `applyView` with text `"ann"` matches the name or any cell, case-insensitively. Folder `""` keeps only top level. Status `"active"` matches a row whose key is `Status` with value `Active`.
  - Sorting by a column key ascending puts `"2"` before `"10"`, and rows with an empty value last; descending also keeps empty values last.
  - The default view sorts by `modified_ms` descending.
  - `nextSort({key:"edited",desc:true},"edited")` gives `desc:false`. `nextSort(..., "name")` gives `{key:"name",desc:false}`.
  - `statusValues` returns `null` with no status key. `folders` puts `""` first.
  - `clampIndex(5, 2) === 1` and `clampIndex(0, 0) === -1`.
- [ ] **Step 2:** `npx vitest run src/notes/table`. Expect FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** `npx vitest run src/notes/table && npx tsc --noEmit`. Expect PASS.
- [ ] **Step 5:** Commit `feat: notes table model` (3 files).

### Task 3: Table pane

**Files:**
- Modify: `src/shell/panes.ts`:
  - add `| { kind: "table" }` to `PaneParams`;
  - `paneTitle` returns `"Table"`;
  - the singleton check in `openPane` covers `settings` **and** `table`, via one `kind === "settings" || kind === "table"` condition, not a copy.
- Modify: `src/shell/panes.test.ts`: add `openPane table` tests that mirror the existing `openPane settings` pair (it is titled `Table`, and a second open focuses the first tab instead of adding one).
- Modify: `src/shell/Shell.tsx`: `table: TablePane` in `COMPONENTS`.
- Create: `src/notes/table/TablePane.tsx` and `src/notes/table/table.css` (a separate commit is allowed to keep each commit under 5 files).

**Interfaces:**
- Consumes: everything from Task 2; `api.notesTable`; `api.errorText`; `age(sec, nowMs)` from `src/today/cards.ts` (pass `Math.floor(modified_ms / 1000)`); `openPane("notes", { kind: "editor", path })`; `listen("fs://changed", reload)`, cleaned up the way `NotesSidebar.tsx:46` does it.
- Produces: `export function TablePane(): JSX.Element`.

**Behavior:**
- **Toolbar, left to right:**
  - a `<select>` Folder (`All folders`, then `folders()` with `""` shown as `(top level)`);
  - a status `<select>` (`Any` plus `statusValues()`), rendered only when `statusValues()` is not null;
  - the `Filter…` input;
  - the right-aligned count.
- **Table:** headers are Name, the `columns()` labels, then Edited. The active sort header shows `↑` or `↓`. Clicking a header calls `nextSort`.
- **Rows:**
  - a cell shows `—` when empty;
  - clicking a row opens the note;
  - ↑ and ↓ move the grey selection (`clampIndex`), and Enter opens the selected note;
  - an error shows its `errorText` in place of the table.
- **Style:** match mockup A and the existing sidebar row tokens. Use CSS variables only, no hard-coded colors.

- [ ] **Step 1:** Write the `openPane table` tests. Run `npx vitest run src/shell/panes.test.ts`: they FAIL.
- [ ] **Step 2:** Make the panes.ts change. The tests PASS.
- [ ] **Step 3:** Write `TablePane.tsx` and `table.css`, and wire them into `COMPONENTS`.
- [ ] **Step 4:** `npx tsc --noEmit && npx vitest run`. All PASS.
- [ ] **Step 5:** Commits: `feat: table pane kind` (panes.ts and its test), then `feat: notes table pane` (TablePane, css, Shell).

### Task 4: Ways in

**Files:**
- Modify: `src/shell/Icon.tsx`: add a `table` path in the existing 24×24 stroke style. A 3-row grid, for example `"M4 5h16v14H4zM4 10h16M4 15h16M10 5v14"`.
- Modify: `src/sidebars/NotesSidebar.tsx`: add an `icon-btn` with `aria-label="Open table"` and `title="Open table"` before the `+` button in `.sidebar-header`. It runs `openPane("notes", { kind: "table" })`.
- Modify: `src/palette/commands.ts`: add `{ id: "notes-table", label: "Notes: Open Table", run }`. `run` switches to the `notes` workspace, then calls `openPane("notes", { kind: "table" })`, mirroring `settings-open`.
- Modify: `src/palette/commands.test.ts`: assert that a command with id `notes-table` and label `Notes: Open Table` exists.

- [ ] **Step 1:** Add the test. `npx vitest run src/palette`: FAIL.
- [ ] **Step 2:** Implement all three edits.
- [ ] **Step 3:** `npx tsc --noEmit && npx vitest run && (cd src-tauri && cargo test)`. All PASS.
- [ ] **Step 4:** Commit `feat: open the notes table from sidebar and palette` (4 files).
