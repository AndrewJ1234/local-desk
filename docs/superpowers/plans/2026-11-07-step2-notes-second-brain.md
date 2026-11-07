# Step 2 — Notes, Links, Search, Thought Map: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Wikilinks, tags, backlinks, full-text/date/subject search, automatic "similar thoughts", a thought map, subject timelines, a no-duty daily page, and any-pane-anywhere split screen.

**Architecture:** A Rust `index` module parses every `.md` under `~/big-app-data/notes/` into *thoughts* (notes and captures), stores them in a rebuildable SQLite file (`~/big-app-data/index.sqlite`, FTS5 for text), and answers four read-only commands. The index re-syncs (mtime walk) whenever step 1's watcher emits `fs://changed`, then emits `index://changed`. The React side adds CodeMirror link/tag decorations, a Connections strip, a Text mode in the Search panel, and two new pane types (graph, timeline).

**Tech Stack:** Rust (`rusqlite` with `bundled` — SQLite + FTS5 compiled in, no system lib), React/TS, CodeMirror 6, `d3-force` (layout only; drawing is plain Canvas 2D).

**Spec:** `docs/superpowers/specs/2026-11-07-step2-notes-second-brain-design.md` — read it first; this plan does not repeat its *why*.

## Global Constraints

- **Each commit touches fewer than 5 files** (owner rule). Each task lists its commits; a lockfile counts as a file.
- No network: no HTTP crates, no new capability beyond `allow-<new command>` grants on the **main** window only. Capture window unchanged.
- No streaks, missed-day counters, badges, or empty daily files anywhere (spec §2 anti-goals).
- Index is derived data: deleting `index.sqlite` must lose nothing; it rebuilds on next launch.
- Index paths are stored **relative to `notes/`**; commands return absolute paths (`notes_dir().join(rel)`).
- Tag rule (Rust and TS must agree): `#` + letter, then letters/digits/`-`/`_`/`/`; case-insensitive (store lowercase); not preceded by a letter, digit, `_`, `/`, `#` or `&`; `# ` (hash + space) is a heading, not a tag. Ignored in code spans and fenced blocks.
- Link rule: `[[target]]` or `[[target|shown]]`; target trimmed, stored lowercase; ignored in code. Resolution: case-insensitive match on file stem (or on `folder/stem` if the target has `/`); several matches → shortest `rel` wins.
- macOS look from step 1 redesign: system font, `--accent` blue, tokens in `src/styles.css`. New CSS goes in `styles.css` using existing tokens.
- Respect `prefers-reduced-motion` (graph: compute layout without animating).
- New Rust deps: `rusqlite` (bundled). New npm deps: `d3-force` (+ `@types/d3-force` dev). Justify both in the PR.

## Review Focus

1. **Odd query text** (`"`, `*`, `-`, `AND`, `(`, a lone `#`) in search must never raise an FTS error — each word is quoted. Test in Task 5.
2. **Broken or unreadable files** (non-UTF-8, over 5 MB, deleted mid-sync) are skipped; one bad file never stops a sync. Test in Task 6.
3. **Corrupt or old `index.sqlite`** (garbage bytes, other `user_version`) is deleted and rebuilt, not a crash. Test in Task 3.
4. **Non-ASCII words** (`café`, `Ärger`, `日本`) are searchable and count for similarity. Tests in Tasks 1 and 5.
5. **A thought that no longer exists** (note deleted after the map/search loaded) opens with the editor's normal error, not a crash; lists refresh on `index://changed`. Hand check in Task 12 Step 3 (Rust side pinned by `remove_file_clears_every_table`, Task 3).

---

## File Structure

```
src-tauri/src/index/
  mod.rs        start(app): open index, initial sync thread, fs://changed listener → sync → emit index://changed
  parse.rs      strip_code, links, tags, words (pure)
  thoughts.rs   split a file into Thought values (pure)
  db.rs         Index: open/schema/rebuild-on-mismatch, replace_file, remove_file, file_mtimes
  similar.rs    recompute(&Index): TF-IDF over `terms`, writes `similar`
  sync.rs       sync_all(&mut Index, notes_dir), index_path(data_dir)
  query.rs      parse_query, search, connections, graph, timeline (read-only)
  commands.rs   search_thoughts, note_connections, thought_graph, subject_timeline
src/lib/api.ts                 + index types/calls, onIndexChanged
src/notes/links.ts (+test)     findLinks, findTags, resolveLink (pure, mirrors Rust rules)
src/notes/editorLinks.ts       CodeMirror: decorations, ⌘-click, [[ completion
src/notes/Connections.tsx      backlinks + similar strip under a note
src/notes/dateRange.ts (+test) date-filter choices → {from, to}
src/search/TextSearch.tsx      Text mode of the Search panel
src/graph/graph.ts (+test)     aroundNode, radius (pure)
src/graph/GraphPane.tsx        canvas + d3-force
src/timeline/timeline.ts (+test)  monthCounts (pure)
src/timeline/TimelinePane.tsx
src/notes/daily.ts (+test)     adjacentDaily, dailyPathFor (pure)
```

---

### Task 1: Markdown parsing (links, tags, words)

**Files:**
- Create: `src-tauri/src/index/mod.rs` (only `pub mod parse;` for now), `src-tauri/src/index/parse.rs`
- Modify: `src-tauri/src/lib.rs` (add `pub mod index;`)

**Interfaces — Produces:**
- `pub fn strip_code(text: &str) -> String` — fenced blocks (``` or ~~~ fences) and inline backtick spans replaced by spaces; line count unchanged.
- `pub fn links(text: &str) -> Vec<String>` — lowercase targets, in order, duplicates kept.
- `pub fn tags(text: &str) -> Vec<String>` — lowercase, without `#`.
- `pub fn words(text: &str) -> Vec<String>` — on `strip_code` output, with links' `[[ ]]` and tags removed; split on non-alphanumeric (`char::is_alphanumeric`); lowercase; keep words with ≥ 3 chars (CJK: ≥ 1 char) that are not in a fixed English stop-word list (`const STOP: &[&str]`, ~100 common words: the, and, that, with, have, this, from, they, was, for, are, but, not, you, all, can, had, her, his, one, our, out, just, about, what, when, which, would, there, their, will, been, into, more, some, than, then, them, these, very, also, only, over, such, your, its, did, get, got, how, who, why, really, like, think, today, …).

- [ ] **Step 1: Write failing tests** in `parse.rs` `#[cfg(test)]`:
  - `links_basic_alias_and_code`: `links("see [[Project Review]] and [[a/B|shown]] `[[no]]`\n```\n[[no2]]\n```")` == `["project review", "a/b"]`.
  - `tags_rules`: `tags("#Work #work/meetings x#no ## heading # h #9no &#38; `#code` #energy.")` == `["work", "work/meetings", "energy"]`.
  - `heading_is_not_tag`: `tags("# Title\n## Sub")` is empty.
  - `words_unicode_and_stopwords`: `words("The café was Ärger [[Link]] #tag 日本")` == `["café", "ärger", "日本"]`.
  - `strip_code_keeps_lines`: `strip_code("a\n```\nb\n```\nc").lines().count()` == 5.
- [ ] **Step 2:** `cd src-tauri && cargo test index::parse` → FAIL (not defined).
- [ ] **Step 3:** Implement the four functions (hand-written scanners; no Markdown crate — the rules above are the whole grammar we need).
- [ ] **Step 4:** `cargo test index::parse` → PASS.
- [ ] **Step 5: Commit** (3 files) `feat: parse wikilinks, tags and words from notes`

---

### Task 2: Split files into thoughts

**Files:** Create `src-tauri/src/index/thoughts.rs`; Modify `src-tauri/src/index/mod.rs`.

**Interfaces — Produces:**
```rust
#[derive(Debug, Clone, PartialEq, serde::Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Kind { Note, Capture }
#[derive(Debug, Clone, PartialEq)]
pub struct Thought { pub line: u32 /*1-based*/, pub kind: Kind, pub date_ms: i64, pub title: String, pub body: String }
pub fn split(rel: &str, content: &str, mtime_ms: i64) -> Vec<Thought>
```
- Daily page = `rel` matches `daily/YYYY-MM-DD.md`. Its captures: lines under the `## Captured` heading starting `- HH:MM ` plus following lines indented two spaces, up to the next entry, next `#` heading, or EOF (same shape `daily::append_capture` writes). Each capture → `Kind::Capture`, `line` = its first line, `date_ms` = local date + HH:MM (chrono `Local`), `title` = first 60 chars of its text (time prefix removed), `body` = its text with continuation lines joined by `\n`.
- Every file also yields one `Kind::Note` thought: `line` 1, `title` = first `# ` heading text or file stem, `body` = the file with capture lines removed. `date_ms` = the daily date at 00:00 local for daily pages, else `mtime_ms`.
- A daily page whose note body is only its title line yields **no** note thought (no empty dots).

- [ ] **Step 1: Failing tests:** `daily_page_yields_captures_and_body` (a daily page with title, 2 captures — one multi-line —, and a `## Plans` section: 2 captures with lines 4 and 5, titles without times, second body has 2 lines; note body contains "## Plans" but no capture text); `daily_title_only_yields_only_captures`; `plain_note_uses_heading_and_mtime` (`title` "Ideas" from `# Ideas`, `date_ms` == mtime); `note_without_heading_uses_stem` (`rel` `work/stuck.md` → "stuck").
- [ ] **Step 2:** `cargo test index::thoughts` → FAIL.
- [ ] **Step 3:** Implement `split`.
- [ ] **Step 4:** `cargo test index::thoughts` → PASS.
- [ ] **Step 5: Commit** (2 files) `feat: split notes and daily pages into thoughts`

---

### Task 3: SQLite index store

**Files:** Create `src-tauri/src/index/db.rs`; Modify `src-tauri/src/index/mod.rs`, `src-tauri/Cargo.toml`, `src-tauri/Cargo.lock`.

**Interfaces:**
- Consumes: `parse::{links, tags, words}`, `thoughts::{Thought, Kind}`.
- Produces:
```rust
pub struct Index { pub(crate) conn: rusqlite::Connection }
#[derive(Debug, thiserror::Error, serde::Serialize)]
pub enum IndexError { #[error("index error: {0}")] Db(String), #[error(transparent)] Path(#[from] crate::paths::PathError) }
impl From<rusqlite::Error> for IndexError
impl Index {
  pub fn open(path: &Path) -> Result<Index, IndexError>      // creates/repairs, see below
  pub fn open_in_memory() -> Result<Index, IndexError>       // tests
  pub fn replace_file(&mut self, rel: &str, mtime_ms: i64, thoughts: &[Thought]) -> Result<(), IndexError>
  pub fn remove_file(&mut self, rel: &str) -> Result<(), IndexError>
  pub fn file_mtimes(&self) -> Result<HashMap<String, i64>, IndexError>
}
```
- Schema (exact; `PRAGMA foreign_keys = ON` on every open; `PRAGMA journal_mode = WAL` for file DBs):
```sql
CREATE TABLE files(rel TEXT PRIMARY KEY, mtime_ms INTEGER NOT NULL);
CREATE TABLE thoughts(id INTEGER PRIMARY KEY, rel TEXT NOT NULL REFERENCES files(rel) ON DELETE CASCADE,
  line INTEGER NOT NULL, kind TEXT NOT NULL, date_ms INTEGER NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL);
CREATE INDEX thoughts_rel ON thoughts(rel);
CREATE VIRTUAL TABLE thoughts_fts USING fts5(body, tokenize = 'unicode61 remove_diacritics 2');  -- rowid = thoughts.id
CREATE TABLE links(thought INTEGER NOT NULL REFERENCES thoughts(id) ON DELETE CASCADE, target TEXT NOT NULL);
CREATE TABLE tags(thought INTEGER NOT NULL REFERENCES thoughts(id) ON DELETE CASCADE, tag TEXT NOT NULL);
CREATE TABLE terms(thought INTEGER NOT NULL REFERENCES thoughts(id) ON DELETE CASCADE, word TEXT NOT NULL, n INTEGER NOT NULL);
CREATE TABLE similar(a INTEGER NOT NULL REFERENCES thoughts(id) ON DELETE CASCADE,
  b INTEGER NOT NULL REFERENCES thoughts(id) ON DELETE CASCADE, score REAL NOT NULL, shared TEXT NOT NULL);
CREATE INDEX links_target ON links(target); CREATE INDEX tags_tag ON tags(tag); CREATE INDEX terms_word ON terms(word);
PRAGMA user_version = 1;
```
- `open`: if the file can't be opened as SQLite, or `user_version != 1`, delete the file (and `-wal`/`-shm`) and create fresh. Tags are also stored as terms `#tag` so similarity counts shared tags.
- `replace_file` / `remove_file`: one transaction; delete the file's `thoughts_fts` rows explicitly (FTS has no cascade), then cascade via `files`.

- [ ] **Step 1:** `cd src-tauri && cargo add rusqlite --features bundled`.
- [ ] **Step 2: Failing tests:** `replace_twice_is_idempotent` (row counts equal after 2 identical calls); `remove_file_clears_every_table` (all 7 tables have 0 rows for that file — privacy test 2); `garbage_file_is_rebuilt` (write `b"not sqlite"` to a temp path → `open` succeeds, `files` empty); `old_version_is_rebuilt` (set `user_version = 0`, reopen → schema present, rows gone).
- [ ] **Step 3:** `cargo test index::db` → FAIL. **Step 4:** implement. **Step 5:** → PASS.
- [ ] **Step 6: Commit** (4 files) `feat: add rebuildable SQLite note index`

---

### Task 4: Similar thoughts

**Files:** Create `src-tauri/src/index/similar.rs`; Modify `src-tauri/src/index/mod.rs`.

**Interfaces — Produces:** `pub fn recompute(index: &mut Index) -> Result<(), IndexError>` — rewrites the whole `similar` table in one transaction.

Algorithm (decided; constants exact):
- N = number of thoughts; df(w) = thoughts containing w. Keep words with `2 <= df <= max(3, N / 20)` ("unusual shared words").
- Weight = `(1 + ln n) * ln(N / df)`; vectors L2-normalised; cosine via an inverted index over kept words (only pairs sharing a kept word are scored).
- Keep each thought's top **5** partners with score ≥ **0.15**; store each pair once with `a < b`; `shared` = up to 3 shared words with the highest combined weight, comma-joined (tags keep their `#`).
- `// ponytail: full recompute each sync; switch to per-changed-thought updates if a sync of 10k thoughts takes > 1 s.`

- [ ] **Step 1: Failing tests:** `rare_shared_words_link` (3 thoughts: A and B share "lease" and "renewal", C unrelated → one pair A–B, shared contains "lease"); `common_words_do_not_link` (word in every one of 40 thoughts → no pairs); `shared_tag_counts` (two thoughts with only `#energy` in common → linked, shared == "#energy"); `deleted_thought_loses_pairs` (remove_file then recompute → 0 pairs involving it).
- [ ] **Step 2:** FAIL. **Step 3:** implement. **Step 4:** `cargo test index::similar` → PASS.
- [ ] **Step 5: Commit** (2 files) `feat: find similar thoughts by unusual shared words`

---

### Task 5: Read queries

**Files:** Create `src-tauri/src/index/query.rs`; Modify `src-tauri/src/index/mod.rs`.

**Interfaces — Produces** (all `#[derive(Serialize)]`, field names are the TS names):
```rust
pub struct ParsedQuery { pub words: Vec<String>, pub tags: Vec<String>, pub links: Vec<String> }
pub fn parse_query(q: &str) -> ParsedQuery   // `#tag` → tags, `[[Name]]` → links, rest → words (lowercased)
pub struct Hit { pub path: String, pub line: u32, pub kind: Kind, pub date_ms: i64, pub title: String, pub excerpt: String }
pub struct SimilarHit { #[serde(flatten)] pub hit: Hit, pub shared: Vec<String> }
pub struct Connections { pub links_in: Vec<Hit>, pub similar: Vec<SimilarHit> }
pub struct GraphNode { pub id: String, pub label: String, pub kind: String /*note|capture|tag*/, pub path: Option<String>, pub line: Option<u32>, pub degree: u32 }
pub struct GraphEdge { pub source: String, pub target: String, pub kind: String /*link|tag|similar*/ }
pub struct Graph { pub nodes: Vec<GraphNode>, pub edges: Vec<GraphEdge> }
pub fn search(ix: &Index, notes: &Path, q: &ParsedQuery, from_ms: Option<i64>, to_ms: Option<i64>) -> Result<Vec<Hit>, IndexError>
pub fn connections(ix: &Index, notes: &Path, rel: &str) -> Result<Connections, IndexError>
pub fn graph(ix: &Index) -> Result<Graph, IndexError>
pub fn timeline(ix: &Index, notes: &Path, q: &ParsedQuery) -> Result<Vec<Hit>, IndexError>  // tags/links only, newest first
```
- FTS MATCH string: each word as `"word"*` (inner `"` doubled), joined by spaces (= AND). Empty words → no MATCH clause.
- Order: by `bm25(thoughts_fts)` when words exist, else `date_ms DESC`. Limit 200. Excerpt: `snippet(thoughts_fts, 0, '\u{1}', '\u{2}', '…', 16)` with words, else the first 140 chars of `body`. (TS renders `\u0001…\u0002` as `<mark>`.)
- Link filter / backlinks: thought has a `links.target` equal to the note's lowercase stem or lowercase `rel` without `.md`.
- Node ids: note `n:<rel>`, capture `c:<rel>:<line>`, tag `t:<tag>`. Link edges point at the resolved note (Global Constraints rule; unresolved targets produce no edge). `degree` = edge count.

- [ ] **Step 1: Failing tests** (seed an in-memory index with `replace_file` + `similar::recompute`): `parse_query_splits_kinds`; `search_odd_text_never_errors` (each of `"`, `*`, `-x`, `AND`, `(`, `#`, `[[` returns `Ok`) — **Review Focus 1**; `search_unicode` (`café` finds "Café au lait") — **Review Focus 4**; `search_date_range_and_tag` (only the capture inside the range with `#work`); `connections_backlinks_and_similar`; `graph_nodes_edges_ids`; `timeline_newest_first`.
- [ ] **Step 2:** FAIL. **Step 3:** implement. **Step 4:** `cargo test index::query` → PASS.
- [ ] **Step 5: Commit** (2 files) `feat: query the note index`

---

### Task 6: Sync from the notes folder

**Files:** Create `src-tauri/src/index/sync.rs`; Modify `src-tauri/src/index/mod.rs`.

**Interfaces — Produces:**
- `pub fn index_path(data_dir: &Path) -> PathBuf` → `data_dir.join("index.sqlite")`.
- `pub fn sync_all(ix: &mut Index, notes: &Path) -> Result<bool /*changed*/, IndexError>` — `notes::list_notes_in(notes)` for (rel, mtime); re-read files whose mtime differs from `file_mtimes()` via `notes::read_text_in` with a `PathGuard` over `notes`; `thoughts::split`; `replace_file`; `remove_file` for rels no longer on disk; `similar::recompute` only if something changed. A file that fails to read is **skipped** (left out of the index) and the sync continues.

- [ ] **Step 1: Failing tests** (tempdir notes folder): `rebuild_equals_incremental` — privacy test 1: create 3 notes, sync; edit one, delete one, add one, sync after each; compare a full dump (all tables except ids, sorted) with a fresh index synced once at the end; `index_path_inside_data_dir` — privacy test 3 (`index_path(d).starts_with(d)`); `bad_files_are_skipped` — **Review Focus 2**: a non-UTF-8 `.md` and a 6 MB `.md` are absent from `files`, a good note is present, result `Ok`.
- [ ] **Step 2:** FAIL. **Step 3:** implement. **Step 4:** `cargo test index::sync` → PASS.
- [ ] **Step 5: Commit** (2 files) `feat: sync the note index from the notes folder`

---

### Task 7: Run the index in the app

**Files:** Modify `src-tauri/src/index/mod.rs`, `src-tauri/src/lib.rs`.

**Interfaces — Produces:**
- `pub struct IndexState(pub std::sync::Mutex<Index>);` managed by Tauri.
- `pub fn start(app: &tauri::AppHandle) -> Result<(), IndexError>` — `Index::open(&sync::index_path(&paths::data_dir()))`, `app.manage(IndexState(..))`, spawn a thread: `sync_all` then emit `index://changed`; then `app.listen("fs://changed", …)` → send a unit on an mpsc channel; the same thread drains bursts (200 ms) and re-runs `sync_all`, emitting `index://changed` when it returns `true`.
- Called from `lib.rs` setup after `watcher::retarget`.

- [ ] **Step 1:** Implement; run `pnpm tauri dev`, add a note with `#test` in the editor, save.
- [ ] **Step 2: Verify:** `sqlite3 ~/big-app-data/index.sqlite "select tag from tags"` lists `test`; delete `index.sqlite`, relaunch, the same query succeeds again.
- [ ] **Step 3:** `cd src-tauri && cargo test` → all PASS.
- [ ] **Step 4: Commit** (2 files) `feat: keep the note index in sync while the app runs`

---

### Task 8: Index commands and grants

**Files:** Create `src-tauri/src/index/commands.rs`; Modify `src-tauri/src/index/mod.rs`, `src-tauri/src/lib.rs`, `src-tauri/build.rs`, `src-tauri/capabilities/main.json`, `src-tauri/tests/privacy_config.rs`; generated `src-tauri/permissions/autogenerated/<cmd>.toml`.

**Interfaces — Produces** (Tauri commands; all read-only; `path` inputs go through a `PathGuard` over `notes_dir()` and are turned into `rel`):
- `search_thoughts(query: String, from_ms: Option<i64>, to_ms: Option<i64>) -> Result<Vec<Hit>, IndexError>`
- `note_connections(path: String) -> Result<Connections, IndexError>` — `PathError::OutsideAllowed` for files outside `notes/` (the UI hides the strip then).
- `thought_graph() -> Result<Graph, IndexError>`
- `subject_timeline(subject: String) -> Result<Vec<Hit>, IndexError>` — `subject` is `#tag` or `[[Name]]` (via `parse_query`).

Commits (each < 5 files; `cargo build` regenerates `permissions/autogenerated/<cmd>.toml`, which is committed with its registration):
- [ ] **8a** `commands.rs` with all four functions + `mod.rs` (`pub mod commands;`) — not yet registered (2 files). Unit-test the `rel` conversion: `note_connections` on a path outside `notes/` returns `OutsideAllowed`. Message: `feat: add note index commands`.
- [ ] **8b** register `search_thoughts` and `note_connections`: `lib.rs` (`generate_handler!`), `build.rs` (`COMMANDS`), the two generated tomls (4 files). Message: `feat: register search and connections commands`.
- [ ] **8c** same for `thought_graph` and `subject_timeline` (4 files). Message: `feat: register graph and timeline commands`.
- [ ] **8d** grant: add the 4 `allow-…` ids to `capabilities/main.json` and to `MAIN_PERMS` in `privacy_config.rs` (2 files). Message: `feat: let the main window query the note index`.
- [ ] **Verify:** `cd src-tauri && cargo test` → all PASS, including `every_registered_command_needs_a_permission` and `main_window_capability_is_exact`; capture capability test unchanged.

---

### Task 9: Daily page without empty files

**Files:** Modify `src-tauri/src/paths.rs`, `src-tauri/src/daily.rs`, `src/panes/EditorPane.tsx`.

**Interfaces:**
- `PathError` gains `#[error("not found")] NotFound` (serialises as `"NotFound"`); `From<io::Error>` maps `ErrorKind::NotFound` to it.
- `daily::today_path_in` returns the path **without creating** the file (step 1 behaviour reversed per spec §8.1).
- `EditorPane`: when `readText` rejects with `"NotFound"`, open an empty document; the first ⌘S creates the file (`write_text` already creates).

- [ ] **Step 1:** Change test `today_path_creates_title_only_once` → `today_path_does_not_create_file` (asserts `!path.exists()`); add `read_missing_is_not_found` in `notes.rs` tests (or `paths.rs`) asserting `Err(PathError::NotFound)`.
- [ ] **Step 2:** FAIL. **Step 3:** implement (Rust + editor). **Step 4:** `cargo test` and `pnpm test` → PASS.
- [ ] **Step 5: Commit** (3–4 files) `fix: opening today's page never creates an empty file`

---

### Task 10: Frontend API and link/tag rules

**Files:** Modify `src/lib/api.ts`; Create `src/notes/links.ts`, `src/notes/links.test.ts`.

**Interfaces — Produces:**
- `api.ts`: TS mirrors of `Hit` (`kind: "note" | "capture"`), `SimilarHit`, `Connections`, `GraphNode`, `GraphEdge`, `Graph`; `searchThoughts(query, fromMs?, toMs?)`, `noteConnections(path)`, `thoughtGraph()`, `subjectTimeline(subject)`, `onIndexChanged(cb): Promise<UnlistenFn>` (event `index://changed`).
- `links.ts`: `findLinks(text: string): { from: number; to: number; target: string }[]`, `findTags(text: string): { from: number; to: number; tag: string }[]` (offsets in `text`; same rules as Global Constraints; skip code spans/fences), `resolveLink(target: string, notes: NoteMeta[]): NoteMeta | undefined`.

- [ ] **Step 1: Failing tests** mirroring Task 1 cases exactly (same inputs, same lowercase outputs), plus `resolveLink`: case-insensitive stem match; `folder/name` form; shortest `rel` wins between `a/x.md` and `x.md`; unknown → `undefined`.
- [ ] **Step 2:** `pnpm vitest run src/notes/links.test.ts` → FAIL. **Step 3:** implement. **Step 4:** → PASS.
- [ ] **Step 5: Commit** (3 files) `feat: link and tag rules for the editor`

---

### Task 11: Links and tags in the editor

**Files:** Create `src/notes/editorLinks.ts`; Modify `src/panes/EditorPane.tsx`, `src/styles.css`.

**Interfaces:**
- Consumes: `findLinks`, `findTags`, `resolveLink`, `api.listNotes`, `api.createNote`, `api.writeText`, `openPane`.
- Produces: `export function linkExtensions(opts: { openNote(path: string): void; openTag(tag: string): void }): Extension[]` — a `ViewPlugin` decorating visible ranges with classes `cm-wikilink` / `cm-tag`; a `mousedown` handler that on **⌘-click** over a link opens the resolved note, or creates it (`createNote(name)` then `writeText(path, "# <name>\n")`, then open), and over a tag calls `openTag`; an autocomplete source triggered by `[[` listing note stems (`listNotes`).
- `EditorPane` adds `linkExtensions` with `openNote` → `openPane(<this pane's workspace>, {kind: "editor", path})` and `openTag` → timeline pane (Task 15; until then a no-op).
- CSS: `.cm-wikilink { color: var(--accent) }`, `.cm-tag { color: #d0bf69 }`, both `cursor: pointer` while ⌘ is held (`.cm-editor.mod-held`).

- [ ] **Step 1:** Implement; **Step 2: Verify by hand** in `pnpm tauri dev`: type `[[` → completion; ⌘-click existing link opens it; ⌘-click `[[Brand New]]` creates `notes/Brand New.md` with `# Brand New`; links/tags are coloured; normal click only moves the cursor.
- [ ] **Step 3:** `pnpm test` and `npx tsc --noEmit -p .` → PASS.
- [ ] **Step 4: Commit** (3 files) `feat: clickable wikilinks and tags in the editor`

---

### Task 12: Connections strip

**Files:** Create `src/notes/Connections.tsx`, `src/notes/connectionsRows.ts`, `src/notes/connectionsRows.test.ts`; Modify `src/panes/EditorPane.tsx`, `src/styles.css`.

**Interfaces — Produces:** `export function Connections(props: { path: string; onOpen(hit: Hit): void; onShowMap(): void })` — loads `noteConnections(path)`, reloads on `onIndexChanged`; renders nothing if the call rejects (file outside notes) or both lists are empty; otherwise a collapsible strip (collapsed state in `localStorage` key `connections:collapsed`) with "Links to this · n" and "Similar thoughts · n" rows (date, excerpt, "shares: …"), and a "Show on map" button.

- [ ] **Step 1: Failing test** `src/notes/connectionsRows.test.ts` for `connectionRows(c: Connections): Row[]` in `src/notes/connectionsRows.ts` (`Row = { hit: Hit; group: "links" | "similar"; reason?: string }`): a thought that is both a backlink and similar appears once, in "links"; `shared` `["a","b"]` → reason `"shares: a, b"`.
- [ ] **Step 2:** FAIL → implement → PASS. Commit the helper and test (2 files) `feat: group backlinks and similar thoughts`.
- [ ] **Step 3: Verify by hand:** a note linked from a capture shows it under "Links to this"; delete the linking note in Finder → the row disappears within ~1 s (Review Focus 5).
- [ ] **Step 4: Commits** (≤ 4 files each) `feat: show backlinks and similar thoughts under a note`

---

### Task 13: Search by word, date and subject

**Files:** Create `src/notes/dateRange.ts`, `src/notes/dateRange.test.ts`, `src/search/TextSearch.tsx`; Modify `src/search/SearchPanel.tsx`, `src/shell/Shell.tsx`, `src/palette/commands.ts`, `src/styles.css`.

**Interfaces:**
- `export type DateChoice = "any" | "today" | "week" | "month" | "3months" | { from: Date; to: Date }` and `export function dateRange(c: DateChoice, now: Date): { fromMs?: number; toMs?: number }` — week = Monday 00:00 local to now; month = 1st 00:00; 3months = now − 3 calendar months; custom = from 00:00 to `to` 23:59:59.999.
- `TextSearch` (cmdk list like `FileSearch`): input + date chips; calls `searchThoughts` (debounced 120 ms, re-run on `onIndexChanged`); excerpt `\u0001…\u0002` → `<mark>`; Enter/click opens the hit at its line in the Notes workspace; a "Open #tag as timeline" row when the query is exactly one `#tag`.
- `SearchPanel` gains a Files | Text segmented switch (`.segmented`, as on Today). ⌘⇧F (Shell keydown) and palette "Search notes…" switch to Notes, open the sidebar on Search in Text mode, and focus the input.

- [ ] **Step 1: Failing tests** `dateRange.test.ts`: fixed `now` = Fri 2026-11-06 15:00 local → week from Mon 2026-11-02 00:00; month from 2026-11-01; 3months from 2026-08-06 15:00; any → `{}`.
- [ ] **Step 2:** FAIL → implement → PASS. **Commit** (2 files) `feat: date ranges for note search`.
- [ ] **Step 3:** Implement `TextSearch` + panel switch + shortcut/palette; **verify by hand:** a capture is found by one word, by "This week", and by `#tag`; odd input like `"(` shows no error.
- [ ] **Step 4: Commits** (≤ 4 files each) `feat: search notes by word, date and subject`

---

### Task 14: Thought map pane

**Files:** Create `src/graph/graph.ts`, `src/graph/graph.test.ts`, `src/graph/GraphPane.tsx`; Modify `src/shell/panes.ts`, `src/shell/Shell.tsx`, `src/palette/commands.ts`, `package.json`, `pnpm-lock.yaml`, `src/styles.css`.

**Interfaces:**
- `PaneParams` gains `| { kind: "graph"; focus?: string /*node id*/ }`; `openPane` titles it "Thought map". `Shell` `COMPONENTS` gains `graph: GraphPane`.
- `graph.ts`: `aroundNode(g: Graph, id: string, hops: number): Graph` (BFS over edges both ways, keeps edges between kept nodes); `radius(degree: number): number` = `4 + 2.2 * Math.sqrt(degree)` capped at 18.
- `GraphPane`: loads `thoughtGraph()` (reload on `onIndexChanged`); Everything | Around this note switch (Around enabled when `focus` set; defaults to Around if `focus` is set); `d3-force` (`forceLink` distance 40, `forceManyBody` strength −40, `forceCenter`, `forceCollide(radius+2)`); stops at `alpha < 0.01`; with reduced motion, `simulation.stop()` and `tick(300)` before the first draw. Canvas 2D: link/tag edges `rgba(255,255,255,.18)` solid, similar edges dashed `rgba(255,255,255,.08)`; notes `#8e8e93`, captures `#636366`, tags `#d0bf69`, focus `--accent`. Pan (drag empty space), zoom (wheel/pinch, 0.2–4×), hover label, click node → open note/capture (Notes workspace), click tag → timeline (Task 15), drag a node to move it.
- Connections "Show on map" → `openPane(ws, { kind: "graph", focus: "n:<rel>" })` to the right.

- [ ] **Step 1:** `pnpm add d3-force && pnpm add -D @types/d3-force`; commit with nothing else (2 files) `chore: add d3-force for the thought map layout`.
- [ ] **Step 2: Failing tests** `graph.test.ts`: `aroundNode` with hops 1 and 2 on a 5-node chain; `radius(0)`=4, `radius(100)`=18. → FAIL → implement → PASS. Commit (2 files).
- [ ] **Step 3:** Implement `GraphPane`, register pane type and palette command "Open thought map". **Verify by hand** with a generated folder of 5,000 notes (`for i in $(seq 1 5000); do echo "# n$i #t$((i%40)) word$((i%300))" > ~/big-app-data/notes/gen/n$i.md; done` — then delete `gen/`): opens in < 2 s, pans/zooms smoothly, settles and stops.
- [ ] **Step 4: Commits** (≤ 4 files each) `feat: thought map pane`

---

### Task 15: Subject timeline pane

**Files:** Create `src/timeline/timeline.ts`, `src/timeline/timeline.test.ts`, `src/timeline/TimelinePane.tsx`; Modify `src/shell/panes.ts`, `src/shell/Shell.tsx`, `src/notes/editorLinks.ts` caller in `EditorPane.tsx`, `src/graph/GraphPane.tsx`, `src/styles.css`.

**Interfaces:**
- `PaneParams` gains `| { kind: "timeline"; subject: string }` (`#tag` or `[[Name]]`); title = subject.
- `monthCounts(hits: Hit[]): { month: string /*YYYY-MM*/; count: number }[]` — contiguous from the oldest hit's month to the newest, zeros included.
- `TimelinePane`: `subjectTimeline(subject)` (reload on `onIndexChanged`); header (subject, "n thoughts since <month>"); bar chart (`monthCounts`, bars `--accent`, empty months `--border-strong`); list newest first; click opens the thought.
- Wire `openTag` (editor ⌘-click, graph tag click, search "Open as timeline") to `openPane(ws, { kind: "timeline", subject: "#" + tag })`.

- [ ] **Step 1: Failing tests:** `monthCounts` fills gaps (Aug, Oct hits → Aug, Sep 0, Oct); empty input → `[]`. → FAIL → implement → PASS. Commit (2 files).
- [ ] **Step 2:** Pane + wiring; **verify by hand:** ⌘-click `#energy` opens its timeline; counts match.
- [ ] **Step 3: Commits** (≤ 4 files each) `feat: subject timeline pane`

---

### Task 16: Any pane in any workspace (split screen)

**Files:** Modify `src/shell/panes.ts`, `src/shell/panes.test.ts`, `src/palette/commands.ts`, `src/shell/actions.ts` (if a new action is needed).

**Interfaces:**
- `openPane(ws, params, position?: "right" | "below")` — when given, `addPanel({ …, position: { direction } })`; replaces `splitPane` (its callers use `openPane(ws, {kind:"terminal"}, dir)`).
- Palette commands act on the **active** workspace when it has panes (code/notes; else switch to notes): "New terminal to the right", "New terminal below", "Open thought map to the right", "Open note to the right…" (input: note name → `resolveLink` → open).

- [ ] **Step 1: Failing test** in `panes.test.ts`: `openPane` with position passes `position: { direction: "right" }` to a fake `DockviewApi`; without position passes none.
- [ ] **Step 2:** FAIL → implement → PASS.
- [ ] **Step 3: Verify by hand:** Notes: note left, terminal right. Code: code left, note right. Layouts persist after relaunch.
- [ ] **Step 4: Commit** (≤ 4 files) `feat: open any pane beside another in any workspace`

---

### Task 17: Daily page navigation

**Files:** Create `src/notes/daily.ts`, `src/notes/daily.test.ts`; Modify `src/panes/EditorPane.tsx`, `src/today/Today.tsx`, `src/palette/commands.ts`, `src/styles.css`.

**Interfaces:**
- `isDailyPath(path: string): string | null` (returns `YYYY-MM-DD` for `…/notes/daily/YYYY-MM-DD.md`); `adjacentDaily(paths: string[], current: string, dir: -1 | 1): string | null` — nearest existing daily page before/after `current` (skips missing days).
- Editor shows `‹ ›` buttons in a slim header for daily pages (disabled at the ends); no calendar, no gap counters.
- Today's date heading becomes a button → opens today's page in Notes; palette "Open today's page".

- [ ] **Step 1: Failing tests:** `isDailyPath` accepts/rejects; `adjacentDaily` skips gaps and returns `null` at ends. → FAIL → implement → PASS. Commit (2 files).
- [ ] **Step 2:** UI; **verify by hand:** opening today's page on a day with no captures creates no file (Task 9); ‹ › jump across a gap.
- [ ] **Step 3: Commits** (≤ 4 files each) `feat: move between daily pages`

---

### Task 18: Finish

- [ ] `cd src-tauri && cargo test && cargo clippy -- -D warnings`; `pnpm test`; `npx tsc --noEmit -p .`; `pnpm build` → all pass.
- [ ] `cargo audit`, `pnpm audit` → clean or exceptions written in the PR.
- [ ] Walk every acceptance box in spec §11 in `pnpm tauri dev`; record what was seen in the PR.
- [ ] PR description: what/why/evidence, plain-language note on the new privacy-critical index module and the 4 new grants, justification for `rusqlite` and `d3-force`.
