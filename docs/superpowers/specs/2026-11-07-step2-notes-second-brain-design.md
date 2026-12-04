# Step 2 — Notes, Links, Search, and the Thought Map

**Date:** 2026-11-07
**Conforms to:** `2026-11-05-vision-design.md` (privacy invariants in §6 and `CLAUDE.md` apply throughout). Builds on step 1 (`2026-11-05-step1-shell-terminal-design.md`).

## 1. Intent

The owner's thoughts are spread out and hard to find again. Step 2 makes big-app the one place a thought goes, and makes it easy to find again and to see how it connects to other thoughts — "a second brain, so I can understand how I think better" (owner's words).

The owner says plainly: **"I don't like to commit to things."** This is the main design constraint. Step 2 must give value even if the owner writes rarely, never sorts anything, and never adds a link or tag.

Done when the owner can: capture or write a thought with no setup; find it again by a word, by roughly when, or by subject; and open a map that shows connections between thoughts, including ones the owner never made by hand.

## 2. Goals, non-goals, anti-goals

**Goals**
1. `[[wikilinks]]` between notes, with backlinks.
2. `#tags` in notes and captures.
3. Search by **word** (full text), by **when** (date range), and by **subject** (tag or link).
4. A **thought map** (graph) — the owner's favourite: "it gives me random information".
5. A **subject timeline** for any tag or link.
6. **Similar thoughts** found automatically, with no AI and no owner effort.
7. A **daily page** that is always there, with no duty attached.
8. **Split screen**: any pane type can open in any workspace, beside any other.

**Non-goals (later steps)**
- Voice dictation (Whisper) — step 3, immediately after this step. (Owner decision 2026-11-07.)
- Browser pane — stays at step 5. (Owner decision 2026-11-07.) Split screen built here is how a note will later sit beside YouTube.
- AI-based similarity or summaries — later, on-device only (vision §8.9).
- Obsidian vault import or sharing. Notes stay in big-app's own folder, `~/big-app-data/notes/`. (Owner decision 2026-11-07.)
- Rendered Markdown preview, rename/move with link updating, templates.

**Anti-goals (failure even if it works)**
- **Any sense of duty:** streaks, "you didn't write today", counters of missed days, red badges, empty pages that wait to be filled. A week without writing must look exactly like a week with writing, minus the content.
- **Setup before writing:** choosing a folder, title, template, or tag before a thought can be saved.
- **Links/tags as a requirement:** an unsorted thought must still be findable (by word or date) and must still appear in the map (via similarity).
- Anything that sends note content off the machine.

## 3. Units of thought

- A **note** is a `.md` file under `~/big-app-data/notes/` (any subfolder). Its name is the filename without `.md`.
- A **daily page** is `notes/daily/YYYY-MM-DD.md` (format unchanged from step 1 §5.1).
- A **capture** is one `- HH:MM text` entry (plus its continuation lines) under `## Captured` in a daily page.
- Search results, the timeline, and similarity work at the level of **notes and captures**: a capture is its own result/node (dated by its day and time); everything else in a file belongs to its note.
- **Date of a thought:** a capture → its daily page date + time. A daily page's other text → that date. Any other note → file modified time. (Notes have no front matter requirement.)

## 4. Links and tags

### 4.1 Wikilinks
- Syntax `[[Name]]` and `[[Name|shown text]]`. Resolved to a note by name, case-insensitive. If several notes share a name in different folders, the shortest path wins (Obsidian's rule). `[[folder/Name]]` disambiguates.
- In the editor: links are styled (blue) and **⌘-click** opens the target. If the target does not exist, ⌘-click creates `notes/Name.md` (title line `# Name`) and opens it. No dialog.
- Typing `[[` offers note-name completion (CodeMirror autocomplete, already in basicSetup).
- Links inside code spans and fenced code blocks are ignored.

### 4.2 Tags
- Syntax `#tag`: letters, digits, `-`, `_`, `/` (nested, e.g. `#work/meetings`); must start with a letter; case-insensitive (`#Work` = `#work`). A `#` followed by a space (a Markdown heading) is not a tag. Ignored inside code.
- Styled in the editor; ⌘-click opens the tag's timeline (§7).
- Tags work in captures too, including from the quick-capture window.

### 4.3 Backlinks
- When a note is open, a **Connections** section lists: notes/captures that link to it, then its **similar thoughts** (§6). Shown in a collapsible strip at the bottom of the editor pane (my call; placement is the builder's to refine), each row with date and a one-line excerpt; click opens it.

## 5. Search

One search, three kinds of memory. Opened with **⌘⇧F** and from the Notes icon bar (the existing Search icon gains a "Text" mode alongside step 1's file-name search; ⌘P stays file-name only).

- **Word:** full-text, ranked by relevance; matching words highlighted in the excerpt. Prefix matching while typing.
- **When:** a date filter with quick choices — Any time · Today · This week · This month · Last 3 months — plus a custom range.
- **Subject:** typing `#tag` or `[[Name]]` in the box filters to thoughts with that tag / linking to that note. Combines with words and dates.
- Results are notes and captures (§3), newest-first when the box has only filters, relevance-first when it has words.
- Click a result → opens the note at the matching line (captures open the daily page at that line).
- Search covers every `.md` under `notes/`. It updates within a second of a save or an external change (step 1's file watcher).

## 6. Similar thoughts (no AI)

- Each note and capture is compared by its **unusual shared words** (a local word index with TF-IDF-style weighting; very common words ignored) and shared tags.
- Each thought gets its top few matches above a similarity threshold. These show in Connections (§4.3) with the reason ("shares: energy, meeting, #work"), and as faint lines in the map (§7.1).
- Runs entirely on the Mac over the local index; no model, no network. On-device AI similarity may replace or join it in a later step.

## 7. Seeing connections

Both views are new **pane types**, so they can open in any workspace and sit beside anything (§8).

### 7.1 Thought map (graph)
- Dots: notes, captures, and tags. Lines: wikilinks (solid), tag use (solid, tag-coloured), similarity (faint, dashed).
- Dot size grows with how many connections it has, so recurring subjects stand out.
- Two modes, a switch in the pane's corner: **Everything** (the whole second brain — the "random information" view) and **Around this note** (the open note plus 2 hops).
- Drag to pan, pinch/scroll to zoom, hover shows the title, click opens the thought, ⌘-click a tag opens its timeline.
- Layout is a force-directed simulation that settles and stops (no constant motion). With *Reduce motion* on, it computes the layout without animating.
- Opened from the palette ("Open thought map"), and from a button in the Connections strip ("Show on map").
- Must stay responsive for at least 5,000 dots (the builder should test with generated notes).

### 7.2 Subject timeline
- For one tag or one note's incoming links: every thought about it, newest first, each with date and excerpt.
- A small bar chart on top: how many thoughts per month, so the owner sees when a subject came up and how it changed.
- Opened by ⌘-click on a tag, clicking a tag dot in the map, or `#tag` in search ("Open as timeline").

## 8. Daily page and split screen

### 8.1 Daily page
- "Open today's page" (palette, and the Today workspace's heading) opens `daily/YYYY-MM-DD.md`, creating it only when the owner actually types or captures — **opening never creates an empty file** (no empty pages piling up).
- In a daily page tab: previous/next day controls that skip days with no page. No calendar of gaps, no counters.
- Captures (quick-capture window and Today) work exactly as in step 1.

### 8.2 Split screen
- Every pane type — terminal, editor, thought map, timeline (and later browser) — can open in any workspace that has panes (Code, Notes; later Journal/Finance). Today stays a dashboard without panes, as in step 1.
- Palette commands "Open … to the right" / "below" for each type, and the existing drag-to-edge docking, are the ways to make a split. Each workspace keeps its own layout as in step 1.
- Use case to verify: Notes workspace with a note on the left and a terminal on the right; Code workspace with code on the left and a note on the right.

## 9. Data and index

- Notes remain plain `.md` files, readable by any tool. The app never rewrites a note except to save the owner's own edits (⌘S, or auto-save 1 s after typing pauses) or to append a capture.
- A **local index** (SQLite with full-text search) holds: thoughts (§3), links, tags, word statistics for similarity, and dates. It is **derived data**: it can be deleted and rebuilt from the files at any time, and is rebuilt automatically if missing or from an older format.
- Location: `~/big-app-data/index.sqlite` (vision §6.1: structured personal data lives in the data folder). Not synced, not backed up specially (it is rebuildable).
- Kept in sync via the step 1 file watcher; a full rebuild of 5,000 notes must finish fast enough not to block the UI (runs in the background; search shows "Indexing…" until ready).

## 10. Privacy & security

Privacy-critical modules (per `CLAUDE.md`): the new SQLite/index layer, and any capability change.

- No network. No new capability permissions beyond new app commands (search, index, graph data, create note from link), each scoped to the main window.
- All index reads/writes go through one small Rust module. Index content never leaves the process except as results to the main window.
- Note creation from a wikilink uses step 1's path guard (inside `notes/` only; names with `..`, `/` escapes, or reserved characters rejected).
- Terminal start-dir rule unchanged: never the data folder (the index file is in the data folder too).

**Tests that must exist** (each fails if its invariant breaks):
1. Index rebuild from files equals the incremental result after a sequence of creates/edits/deletes.
2. Deleting a note removes all of its thoughts, links, tags, and similarity edges from the index.
3. The index file path is inside the data folder; creating a note from a wikilink cannot write outside `notes/`.
4. Link and tag parsing: code spans/blocks ignored, headings are not tags, alias syntax, case rules.
5. Existing privacy tests (no network crates, exact capabilities, CSP) still pass, updated only by the new command grants.

## 11. Acceptance criteria

- [ ] Type `[[` → completion; ⌘-click opens or creates the note; backlinks show on the target.
- [ ] `#tag` in a capture from another app appears in that tag's timeline within a second.
- [ ] Search finds a capture by one word, by "This week", and by `#tag`; clicking opens it at the line.
- [ ] Opening a daily page with no captures shows an empty editor but creates no file until the owner types.
- [ ] Thought map shows notes, captures, tags, and similarity lines; Everything / Around this note switch; click opens.
- [ ] Two thoughts with no links or tags but shared unusual words appear as "similar" to each other.
- [ ] A note opens beside a terminal in the Notes workspace, and beside code in the Code workspace.
- [ ] No streaks, counters of missed days, or empty daily files appear anywhere.
- [ ] §10 tests pass; `cargo audit` / `pnpm audit` clean or exceptions explained; no outbound connections.

## 12. Left to the builder

- Graph rendering and force-layout library choice (must justify any new dependency per `CLAUDE.md`; small and widely used).
- SQLite crate choice (vision lists `rusqlite` or `sqlx`) and the full-text tokenizer; Markdown parsing approach for links/tags.
- Similarity weighting details, thresholds, and how many matches to keep.
- Exact layout of the Connections strip, the search filters, and the timeline chart, within the macOS look shipped after step 1.
- Commit sizing: each commit touches fewer than 5 files (owner rule).

## 13. Calls made by the assistant (owner to confirm)

- Captures are their own search results and map dots; other text belongs to its note.
- Wikilink resolution follows Obsidian's rules (name, case-insensitive, shortest path wins).
- ⌘-click (not plain click) follows links and tags, so editing text stays normal.
- Connections strip at the bottom of the editor pane.
- ⌘⇧F for text search; ⌘P stays file-name search.
- Opening today's page never creates an empty file.
- Index in `~/big-app-data/index.sqlite`, rebuildable; SQLite arrives in step 2 instead of step 4.
- Similarity by shared unusual words and tags, no AI in step 2.
