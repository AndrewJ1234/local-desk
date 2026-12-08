# Remember window size and position (design, short)

Owner-approved 2026-12-07 ("1 yes").

- **Why:** the main window opens at 1400×900 every launch; the owner resizes and moves it each time.
- **What:** the main window reopens at its last size, position, and maximized/full-screen state. If the saved spot is on a screen that is gone, it opens on a screen that exists (never off-screen).
- **How (chosen):** official `tauri-plugin-window-state` 2.x, registered in Rust. Main window only — the `capture` window is denylisted (it is fixed-size, centered, hidden). Restore size, position, maximized, fullscreen only (not visibility or decorations: main uses an overlay title bar; capture/hide-on-close is app-owned).
- **Where saved:** the plugin's file in the app config folder (`~/Library/Application Support/<identifier>/`), not the data folder. Window geometry is not personal data. No network.
- **Privacy:** no webview grant (`window-state:*` stays out of every capability); the dependency-graph test must still pass (plugin adds no network crates).
- **Non-goals:** one saved layout per screen setup; a Settings toggle; a "reset window" command.
- **Approaches:** (chosen) plugin; hand-written save/restore in Rust (~80 lines + monitor checks the plugin already has); nothing (status quo).
- **Left to builder:** confirm in plugin source when it saves (window moved/resized, exit) given main hides on close instead of closing, and that restore skips an off-screen position.
