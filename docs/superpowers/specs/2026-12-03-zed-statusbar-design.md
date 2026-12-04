# Zed-style status bar (design)

**Why:** the owner likes Zed's quiet UI: tiny grey panel icons in the status bar, each with a key, nothing else on screen. Zed's file search is not wanted; ours (⌘P, Search panel) stays.

**Approaches:** A) status bar becomes the toolbar, sidebar on the right (picked); B) shrink the left icon column in place (does not feel like Zed); C) A plus a Zed title bar and terminal-dock buttons (later step).

**Design (A):**
- Left icon column removed. Its Files / Search / Git icons move to the status bar's left, 14px, grey; the open panel is tinted (accent; white on Pink).
- Status bar right: Terminal toggle (Code only, ⌃`) and the dictation mic.
- The shortcut text line is removed; each icon's tooltip names its key.
- New keys (menu accelerators, so they work while a terminal or web page has focus): Files ⌘⇧E, Git ⌃⇧G (VS Code's). Existing: ⌘B sidebar, ⌘⇧F search, ⌃` terminal. ⌘⇧E in Notes shows Notes' files; from other workspaces it goes to Code.
- Sidebar moves to the right side (Code and Notes); its resize handle is on its left edge.

**Non-goals:** keymap presets (VS Code / Cursor), new themes, Zed title bar, terminal-dock buttons. Ask the owner after this lands.

**Mockup:** `.superpowers/brainstorm/97675-1796344504/content/statusbar-icons.html`.
