# Code tabs sorted by folder (2026-11-22)

Owner choice (2026-11-22): mockup A in `.superpowers/brainstorm/60582-1795325119/content/code-tabs-v2.html`.

## Why
In the Code workspace, file tabs show in the order they were opened, mixed with terminal tabs, with no folder shown. With many open files (11 in the owner's screenshot) it is hard to find a file or see where it comes from. Deep folders (`frontend/src/components/ui/…`) must not make it worse.

## What the owner sees
- **Order:** file tabs are sorted by their full path inside the project (folder, then name; files in the project root come after files in folders). Files in the same folder, and nested folders, sit together.
- **Folder hint:** each file tab shows its **nearest folder** in small faint text before the name: `ui/ Button.tsx`. A root file shows the name only.
- **Same names:** if two open tabs would read the same (`ui/ index.ts` twice, from different `ui` folders), each adds one more folder until they differ: `web/ui/ index.ts`, `admin/ui/ index.ts`.
- **Hover** on a file tab shows the full path inside the project.
- **Terminals** stay at the right end, after all file tabs.
- **Too many tabs:** dockview's built-in "⌄ N" list shows the tabs that do not fit (already there; it gets the app's look).
- **Bug fix:** on an inactive tab, the hover × covers the name ("pre-p×h"). The × gets its own space at the end of the tab on hover, so the name never sits under it.

## Terminal under the file: ⌃` (added by the owner, 2026-11-22)
Pressing Control + ` (the key under ~) in Code, like VS Code:
- **No terminal under the file yet:** a new terminal opens **below** the file (split, about one third of the height) in the project folder, and gets focus.
- **Terminal below is showing and has focus:** it **hides** (the file takes the full height); the terminal keeps running; focus goes back to the file.
- **Terminal below is hidden:** it shows again, with its output, and gets focus.
- **Terminal below is showing, focus is in the file:** focus moves to the terminal.
- Works the same when the focus is in a terminal (the key must not go into the shell).
- Also a menu item "Toggle Terminal ⌃`" and a ⌘K command, so it can be found.
- ⌘T (new terminal tab) does not change.

## Rules
- Code workspace only. Notes tabs do not change.
- A new file tab goes to its sorted place among the file tabs of its tab group (each split has its own row). The owner can still drag tabs; the next opened file goes to its sorted place among the tabs that are there.
- A new file tab never goes after a terminal tab. New terminal tabs open at the right end, as today.

## Approaches
- **A, sorted + nearest folder (picked).** One row, smallest change, works for any depth.
- B, groups by top-level folder: more structure, but folding chips add UI and state.
- C, open-files list in the sidebar: most organized, biggest change; the top row becomes almost empty.

## Left to the builder
- Where the hint labels are worked out: a pure function `tabLabels(paths) → label per path` (tested: nearest folder, root files, same-name clash, deep paths), used by the tab component.
- How the sorted place is found: compare paths with the existing file tabs in the group, then dockview `panel.api.moveTo({ group, index })` (or `addPanel` with an index).

- ⌃`: a native menu accelerator (fires before the terminal gets the key). "Hide" = maximize the file's tab group (dockview `maximizeGroup`), "show" = exit maximized; nothing is closed, so the shell keeps running. Which terminal is "the one below": the terminal group directly under the active file group; else none.

## Privacy
UI only. No data-folder I/O, no SQLite, no network, no capability change.
