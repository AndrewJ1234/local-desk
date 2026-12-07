# Notes table (design)

**Date:** 2026-12-07 · **Size:** project (one PR) · **Mockup:** `2026-12-07-notes-table-mockup.html`, option **A** (plain list)

## Why
The owner wants Notion/Obsidian-Bases-style overviews of their notes: give a note a few properties (status, date, tags…) and see notes as rows with those properties as columns, sorted and filtered. Notes stay plain `.md` files. There is no new database.

## Owner decisions (2026-12-07)
- **One "Table" tab over all notes.** Folder is a dropdown filter, not a sidebar tree (approach A).
- **Read-only.** View, sort and filter only. Values are edited in the note itself (3a).
- **Columns from frontmatter.** The YAML block between `---` lines at the top of each note (4a).
- **Look: mockup option A.** Plain text values, "—" for empty cells, neutral grey selection.

## Goals
- Every `.md` note under the notes folder is a row. Columns are:
  - **Name**, the file name without `.md`;
  - one column per frontmatter key;
  - **Edited**, shown relative ("2h ago", via the shared `age()` in `src/today/cards.ts`).
- **Sorting:** click a header to sort; click it again to reverse. The default is Edited, newest first. Empty values always sort last.
- **Toolbar** (left to right):
  - **Folder ▾**: "All folders" (the default), then every folder that holds notes, with "(top level)" first.
  - **status ▾**: shown only when some note has a `status` key. Lists its distinct values plus "Any".
  - **Filter…**: a text box that matches, case-insensitive, against the name and every cell value.
  - The count ("9 notes") is right-aligned.
- **Opening a note:** click a row, or move with ↑/↓ and press Enter. It opens in the Notes dock through the existing `openPane`.
- **Ways in:**
  - a small table icon next to + in the Notes sidebar header;
  - ⌘K "Notes: Open Table".
  - Only one Table tab exists; opening it again focuses that tab.
- **Live updates:** the table reloads on the existing `fs://changed` event, the same one the Notes sidebar uses.

## Non-goals
Editing cells, board, calendar or gallery views, formulas, relations, saved views, more than one filter per property, per-folder column sets, typed rendering (dates, checkboxes, links) and a column picker.

## Anti-goals
- Writing to notes from the table.
- A new storage format or a database.
- Any network.
- Slowing the Notes sidebar.

## Frontmatter rules
- Frontmatter counts only when the file starts with `---` on line 1, and ends at the next line that is exactly `---`.
- Supported values:
  - `key: value` is a string; surrounding quotes are stripped.
  - `key: [a, b]` is a list.
  - `key:` followed by `  - item` lines is a list.
  - Lists display joined with ", ".
- Anything else (nested maps, multi-line strings) shows its raw text after `key:`, trimmed. A row never fails because of it.
- A note with no frontmatter has empty property cells.
- Column order follows first appearance across notes, sorted by path. Only the **8** most-used keys become columns, ties broken by first appearance. Other keys are not shown.

## Constraints (privacy-critical: data-folder file I/O)
- A new Rust command `notes_table` reads frontmatter in Rust. It reuses the existing notes walk (`list_notes_in` in `src-tauri/src/notes.rs`): same folder, same `.md` filter, symlinks skipped.
  - It reads at most the first 64 KiB of each file.
  - It returns `{ path, rel, folder, modified_ms, props }`.
- It performs no writes and makes no network calls.
- A test proves it only returns notes under the notes folder and never follows a symlink out of it.
- UI follows the Raycast/Apple design refs in `.superpowers/design/` and the existing `.file-row`/sidebar tokens. It must work in every theme, including Pink.

## Approaches considered
- **(chosen)** Rust walk plus frontmatter parse in one command. This is one IPC call, and file reads stay in the privacy-critical Rust layer.
- Reading every note from TS with `read_text`: N IPC calls, slower on large folders.
- A YAML crate (`serde_yml`): the subset above is ~40 lines, and it avoids a dependency whose predecessor `serde_yaml` is unmaintained.

## Left to the builder
- Markup and CSS file layout, colocated in `src/notes/table/`.
- The icon glyph, matching the existing sidebar icon style.
- Keyboard focus details.

## Calls made after the builder check (mine; owner can override)
- **Tab:** a new pane kind `{ kind: "table" }` in `src/shell/panes.ts`, hosted in the Notes dock like `graph` and `settings`. It is a singleton: opening it again focuses the existing tab.
- **Key matching:** keys match case-insensitively. `Status` and `status` are one column, shown with the spelling seen first, and the status ▾ filter matches any case.
- **Column ranking:** computed over all notes, once per load. Typing in the filter never moves columns.
- **Edited:** file modified time. A git checkout or sync counts as an edit, which is accepted.
- **Truncation:** frontmatter not closed within the first 64 KiB gives no properties for that note. One synchronous command is enough for thousands of notes. No streaming.
- **Sort:** case-insensitive natural compare (`localeCompare` with `numeric: true`), so `2` sorts before `10` and ISO dates sort correctly. Lists sort by their joined text.
