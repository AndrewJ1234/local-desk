# Code search: all open projects + text in code (2026-11-20)

Owner choice (2026-11-20): "Search text in code" and "All open projects"; code text search is a third Search tab.

## 1. File names in every open project
- ⌘P and Search → Files list file names in notes and in **every open Code project** (today: the active project only).
- The UI sends the open project paths (`shell.projects().list`). Rust checks each with `validate_project_dir` — the same check `set_project_dir` uses — so the UI gets no folder it could not already open. A path that fails the check is skipped.
- Each project result shows its project name (in place of "project").
- Opening a file of another project switches to that project first (`shell.switchProject`), then opens the file in its dock.

## 2. Text in code (Search → Code)
- New Rust command `search_code(projects, query)`: plain text, case-insensitive, over the same project roots.
- Skips `.git`, `node_modules`, `target` (same walk as file names), symlinks, files over 1 MB, files with a NUL byte or not UTF-8. At most 300 lines returned. Query under 2 characters → no results.
- Notes are not searched here (Search → Text covers them).
- Results group by file (name, folder, project), one row per line: line number + the line, match marked. A row opens the file at that line.
- ⌘K "Search code…" and ⌘⇧F in the Code workspace open it; ⌘⇧F elsewhere still searches notes.

## Privacy
- Reads project files only (outside the data folder by `validate_project_dir`); no network; no personal data. Results stay in the UI.
