# Step 1 — Shell, Terminal, Today, Quick Capture

**Date:** 2026-11-05
**Conforms to:** `2026-11-05-vision-design.md` (privacy invariants in §6 and `CLAUDE.md` apply throughout).

## 1. Intent

The first usable version of big-app: one window the owner can live in while coding. A real terminal (to run opencode and normal tools), a basic way to open and edit notes and code files, a **Today** dashboard, and a system-wide quick-capture box. It also sets the permanent structure — workspaces, sidebars, panes — that every later step plugs into.

Done when the owner can do a normal coding day inside big-app: run opencode in its terminal, capture thoughts from any app, and see them on Today.

## 2. Window structure (decided with owner via mockups)

### 2.1 Workspace tabs (top)
Fixed set, in order: **Today · Code · Notes · Journal · Finance**. Click or ⌘1–⌘5 to switch. Each workspace has its own pane layout and remembers it.
- **Journal** and **Finance** exist in step 1 but show a placeholder (step 3 / step 4) in the main area only, with no sidebar (owner decision 2026-11-06).
- User-created workspaces (＋ tab) are out of scope.

### 2.2 Sidebar (left, per workspace)
Toggle with ⌘B. Content depends on the active workspace:

| Workspace | Sidebar in step 1 |
|---|---|
| Today | none (dashboard uses full width) |
| Code | file tree of the open project folder; "Open folder…" when none |
| Notes | filter box (filters by filename), **Pinned**, **Recent** (by last modified), collapsed **All files** tree. Tags are step 2. |
| Journal | placeholder (step 3: month calendar with journaled days, recent entries, streak) |
| Finance | placeholder (step 4: budget categories) |

Pinning: right-click a note → Pin/Unpin.

### 2.3 Panes (main area)
- Panes split horizontally or vertically; dividers drag to resize.
- Each pane holds tabs. Dragging a tab onto another pane's left/right/top/bottom edge docks it there; onto the tab strip moves it into that pane. Closing the last tab closes the pane.
- Pane content types in step 1: **terminal**, **editor**.
- Default layouts: Code = terminal left, editor right. Notes = one editor pane.
- All workspace layouts, sizes, open tabs, and the active workspace persist across quit/relaunch.

### 2.4 Global
- **⌘K command palette**: lists every step-1 action (new terminal, split right/down, switch workspace, open folder, new note, toggle sidebar, open Today) with fuzzy filtering.
- Status bar shows key hints.

## 3. Terminal

- Real PTY running the user's login shell (`$SHELL -l`), rendered with xterm.js; PTY via `portable-pty` in Rust.
- Multiple terminals as tabs; resize propagates to the PTY.
- Starting directory: the Code workspace's open project folder if set, else `~`. **Never** the data folder (invariant 7): if the resolved directory is inside `~/big-app-data`, fall back to `~`.
- Must run opencode correctly (colors, full-screen TUI, mouse, copy/paste).
- Terminal command text is not logged anywhere.
- **Lifetime:** closing the main window only hides it, so shells (e.g. opencode mid-task) keep running and are there when the window reopens. Quitting the app ends all shells. On relaunch, terminal tabs come back as fresh shells in their saved directories; scrollback is not restored.

## 4. Editor (minimal)

- CodeMirror 6, plain-text editing with syntax highlighting by file extension (including Markdown).
- Open from Code or Notes sidebar; save with ⌘S; unsaved-changes dot on tab; prompt before closing unsaved.
- **External changes:** a file watcher tracks open files. If a file changes on disk (opencode edited it, or a capture was appended to the daily note), a tab with no unsaved edits reloads silently; a tab with unsaved edits shows a banner "Changed on disk — Reload / Keep mine" and saving is blocked until the owner picks one. Capture-append always writes straight to disk.
- **Not in step 1:** wikilinks, backlinks, tags, rendered Markdown preview, full-text search — all step 2. File create is limited to "New note"; rename/delete happen in Finder or the terminal (pinned notes are stored by path, so a renamed pinned note drops off the Pinned list).

## 5. Data folder

Location: `~/big-app-data/` (fixed in step 1). Not under `~/Documents` or `~/Desktop` (often iCloud-synced) and not in a cloud-sync folder.

```
~/big-app-data/
  notes/                 # all notes, any subfolders the owner makes
    daily/
      2026-11-05.md      # one per day, created on first capture or first open of Today
```

- Created on first launch if missing.
- Pinned notes list and UI/layout state are app settings, stored in Tauri's app config dir (`~/Library/Application Support/<app id>/`), not in the data folder.
- No database in step 1 (nothing needs one yet; SQLite arrives with budget/activity log).

### 5.1 Daily note format
```markdown
# Thursday, November 5, 2026

## Captured
- 09:12 idea: per-tab sidebars for big-app
- 11:40 look into whisper.cpp model sizes
```
Captures append a line `- HH:MM <text>` under `## Captured`, creating the file and heading if needed. Multi-line captures are indented continuation lines under the bullet. The file is plain Markdown; the owner can edit it freely and the app must tolerate edits (re-find the heading; if removed, recreate it at the end).

## 6. Quick capture (system-wide)

- App keeps running in the background with a **menu bar icon** (Open big-app, Quick capture, Quit). Closing the main window does not quit.
- Global shortcut **⌘⇧N** (configurable in a settings file / palette command, since some apps use it) opens a small floating, always-on-top capture window over whatever app is in front.
- Enter saves to today's daily note (§5.1) and closes; Shift+Enter inserts a newline; Esc cancels. Focus returns to the previous app.
- Shows a disabled 🎙 hint for step 3.
- Launch at login: off by default, toggle in the menu bar menu.

## 7. Today dashboard

First workspace. Header with the date; a capture field (same behavior as §6, inline).

Cards (each clickable):
- **Captured today** — today's `## Captured` lines with times. Click one → switches to the Notes workspace and opens today's daily note there at that line.
- **Notes touched** — notes under `notes/` modified today (by file mtime), newest first. Click → switches to Notes and opens it there.

Today has no panes of its own; opening anything from it goes to the Notes workspace.
- **Journal**, **Budget**, **Where your time went** — shown as dimmed "later" cards in step 1.

Updates live when a capture is saved or a note changes.

## 8. Privacy & security (step 1 specifics)

Privacy-critical modules (see `CLAUDE.md`): data-folder file I/O and the Tauri capability/CSP config.

- **No network in step 1.** Main and capture webviews: CSP `default-src 'self'` (plus whatever the dev server needs in dev builds only); no HTTP/fetch permissions in capabilities. No network crates in the Rust backend.
- **Scoped file access.** Rust file commands accept only paths inside `~/big-app-data/notes/` or the currently opened project folder; anything else (including `..` traversal and symlinks resolving outside) is rejected.
- **Allowed project folders.** One project folder at a time, remembered across relaunch. "Open folder…" refuses `/`, `~`, any folder that contains `~/big-app-data`, and any folder inside it.
- Capabilities defined per window from the start (main, capture), so the step 5 browser webview can later get its own capability set with no data commands.

**Tests that must exist** (each fails if its invariant breaks):
1. Capability files grant no network/HTTP permissions; CSP string contains no remote sources.
2. Path guard rejects paths outside allowed roots, `..` traversal, and symlink escapes; "Open folder" rejects `/`, `~`, and folders containing or inside the data folder.
3. Terminal start-dir resolution never returns a path inside the data folder.
4. Capture append: creates file + heading when missing, appends under existing heading, recreates heading if the owner deleted it, preserves the rest of the file byte-for-byte.

## 9. Acceptance criteria

- [ ] App launches; five workspace tabs; ⌘1–⌘5 switch; layouts persist across relaunch.
- [ ] Panes split, resize, and dock by dragging tabs to edges.
- [ ] Terminal runs zsh and opencode with correct rendering and resizing; never opens in the data folder.
- [ ] Code sidebar shows a chosen project folder; files open, edit, and save.
- [ ] Notes sidebar shows Pinned / Recent / All files with filename filter; new note via palette.
- [ ] ⌘⇧N from another app (e.g. Chrome) opens the capture box; saved text appears in today's daily note and on Today within a second.
- [ ] Menu bar icon; closing the window keeps capture working.
- [ ] ⌘K palette lists and runs all step-1 actions.
- [ ] All §8 tests pass; `cargo audit` and `npm audit` clean (or exceptions explained in the PR).
- [ ] A network monitor (e.g. Little Snitch) shows no outbound connections from big-app during normal use (release build).

## 9a. Build & signing (decided with owner)

- Personal use on the owner's Mac only; no distribution.
- Builds are signed with a **self-signed code-signing certificate** the owner creates once in Keychain Access, so the app keeps a stable identity across rebuilds (macOS permissions, launch-at-login, and Little Snitch rules persist). No Apple Developer Program or notarization.
- The plan includes a one-time setup step for creating the certificate (owner-run, with exact instructions) and configures the Tauri build to sign with it.

## 10. Out of scope (later steps)

Wikilinks/backlinks/tags/search/Markdown preview, and the linking + search foundation from vision §8.1 (step 2 — links are plain Markdown paths, so step 1 needs no shared reference model or index); voice journaling, calendar, streaks, nudges (step 3); budget and SQLite (step 4); browser pane (step 5); activity log (step 6); custom workspaces; configurable data folder location; Obsidian import.

## 11. Calls made by the assistant (owner to confirm)

- Workspace order Today · Code · Notes · Journal · Finance; Journal/Finance as placeholders.
- Data folder fixed at `~/big-app-data/`; app/layout settings in the app config dir.
- A basic CodeMirror editor ships in step 1 (needed to open files at all); Markdown features wait for step 2.
- No SQLite until a module needs it.
- Captures stored in the daily note under `## Captured` as `- HH:MM text`.
- Menu bar icon and background running (required for system-wide capture); launch-at-login off by default.
- Notes "touched today" determined by file modification time.
- Tags deferred to step 2 (they depend on Markdown parsing).
- Linking + search foundation moved from step 1 to step 2.
- Closing the window hides it (shells keep running); quit ends shells; relaunch starts fresh shells, no scrollback.
- External file changes: silent reload for clean tabs, Reload/Keep mine banner for tabs with unsaved edits.
- One project folder at a time; `/`, `~`, and data-folder-overlapping folders refused.
- Opening from Today goes to the Notes workspace.
- No rename/delete from sidebars in step 1.
