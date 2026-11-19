# Code: Several Projects, Colored and Renamable Terminal Tabs

**Date:** 2026-11-19
**Conforms to:** `2026-11-05-vision-design.md` (Code workspace; invariant 7: new terminals open outside the data folder).
**Owner request (2026-11-08, memory `code-projects-terminal-tabs-idea`):** several projects open in Code and swap between them; terminal tabs with a color, a custom name, and groups. **Owner decision (2026-11-19): approach A — projects work like Browser spaces; usually 3 projects.**

## 1. Intent
The owner works on several projects in parallel. Today Code has one project folder; the file tree, Git panel, search and new terminals all use it. Approach A: **a project is the group**, and **its color is the color of its terminal tabs** — the same idea as Browser spaces.

## 2. Goals
1. **Project switcher** at the top of the Code sidebar: a color dot, the project's folder name and a chevron (`● big-app ▾`). Click → a native menu:
   - one checked item per open project (click switches);
   - "Open Project…" (folder picker; an already open project is switched to, not added twice);
   - "Color" submenu with the 6 space colors (blue, green, orange, red, purple, gray);
   - "Close “<name>”" (only when 2+ projects are open; it closes that project's tabs and stops its terminals; the folder itself is untouched).
   The palette gets "Switch to project <name>" entries and "Open Project…".
2. **Each project keeps its own tabs** (terminals and editors, their layout, splits). All open projects stay loaded; only the active one shows. **Switching does not stop terminals** of the other projects.
3. **The file tree, Git panel, search and new terminals follow the active project** (they already follow `project_dir`; switching sets it).
4. **Tab color:** every terminal tab shows the project's color as a small dot before its name.
5. **Rename:** right-click a terminal tab → "Rename Tab…" → the name becomes editable in place (Enter saves, Esc cancels, an empty name goes back to the automatic one). A custom name is kept across restarts and is not replaced by the folder name when the terminal changes directory.

## 3. Non-goals
- No ⌃1–⌃9 for projects in Code: the terminal owns ⌃ keys (assistant's call). Switch with the menu or the palette.
- No per-project window or process limits; no colors for editor tabs; no drag of tabs between projects.
- No limit on the number of projects (3 is typical).

## 4. How it works
- **Projects list** (`src/code/projects.ts`, pure + tests): `{ path, color }[]` in the webview's local storage (`codeProjects`), like the saved layouts (which already hold folder paths). The active project is the existing `settings.project_dir` (Rust stays its only writer via `set_project_dir`, which already checks the folder). On start, the list always contains the active project.
- **Layouts per project:** `layoutStore` keys become `layout:code:<path>`; the old `layout:code` is used once as the layout of the current project (migration), then removed.
- **Shell:** the Code workspace renders one dockview per open project (React `key` = path), `display: none` for inactive ones. `registerWorkspaceApi("code", api)` always points at the active project's dockview, so ⌘T, ⌘W, `openPane` and the palette keep working unchanged.
- **Terminal tabs:** the project's color is a CSS variable on its dockview container; the terminal tab renderer shows a dot in that color. A custom name is stored in the panel's params (`title`) so it survives layout save/restore.

## 5. Tests
- `projects.ts`: add (no duplicates, next free color), remove (never the last one), set color, load with bad JSON → just the active project, migration of `layout:code`.
- Terminal title rule: a custom title wins over the cwd folder name; an empty custom title falls back.
