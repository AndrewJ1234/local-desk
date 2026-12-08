# Share a note through the macOS Share menu (short design)

**Why:** Get a note onto the phone or into another app (AirDrop, Messages, Notes, Mail) without copying and pasting.

**Owner decisions (2026-12-07):**
- **Where:** "Share…" in a note's right-click menu in the Notes sidebar, plus the ⌘K command "Notes: Share Note…" for the open note.
- **What:** the note's text, as one plain string. Title = file name without `.md`, then a blank line, then the body. The file itself is not shared.
- **Privacy:** the vision §6.1 exception widens to cover a note the owner explicitly shares through the macOS Share menu. big-app makes no network call; macOS and the app the owner picks do the sending.

**Approaches:**
- **A (chosen):** a Rust command shows the native `NSSharingServicePicker` with the text, anchored at the click point in the main window. It is the real macOS menu and lists every share target the Mac has.
- **B (rejected):** copy to the clipboard. Not what was asked.
- **C (rejected):** a Web Share API inside the webview. WKWebView on macOS doesn't expose it to Tauri apps reliably.

**Design:**
- **Rust:** `share_note(path, x, y)`.
  - Reads the note through the same validated data-folder read as `read_text` (`resolve_existing` under the data folder), so only data-folder notes can be shared.
  - Builds the text and shows the picker on the main thread over the main window's content view at point (x, y), given in webview CSS pixels from the top-left.
  - Returns at once; the picker runs by itself.
- **TS:**
  - Sidebar menu item "Share…" passes the right-click point.
  - The palette command emits `share-note`. The focused note editor handles it and anchors at the cursor's screen position, using the same "which editor" rule as `send-task-to-reminders`.
- **No new dependency:** only extra `objc2-app-kit` / `objc2-foundation` features.

**Builder's calls:** where exactly the anchor goes when the cursor isn't visible (fall back to the editor's top-left); the menu item's position in the right-click menu (after Pin).

**Not now:** sharing a file, images or attachments, Share Extensions (sharing into big-app).
