# Open tabs in ⌘K (design, short)

Owner-approved 2026-12-04.

- **Why:** jump straight to an open editor or note tab instead of hunting for it (in-app version of Chrome ⌘⇧A).
- **What:** ⌘K gets an "Open tabs" group: every open editor tab in Code (active project's dock) and Notes. Row = file name + faint folder hint. Selecting switches workspace and focuses the tab via the existing `openPane` (it focuses an already-open editor, no duplicate).
- **Non-goals:** terminal tabs (⌃` covers them), tabs in other Code projects ("Switch to project" covers them), unopened notes (⌘P covers them), new keys or screens.
- **Approaches:** (chosen) extend ⌘K; open tabs in ⌘P (mixes go-to-file with go-to-tab, Cursor keeps them apart); separate tab switcher (new screen).
- **Left to builder:** row markup reuses `.file-row` / `.file-dir`; folder hint from `tabHints`.
