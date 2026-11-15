# Notes: Images and Files

**Date:** 2026-11-15
**Conforms to:** `2026-11-05-vision-design.md` §6 (local-first, network rules), §7a (privacy-critical code), §8.3 (notes are plain `.md` files that any other tool can read).
**Source:** the owner's backlog (`.superpowers/BACKLOG.md`, Notes): "add image via copy and paste to notes", "find from my finder as well", "pdf, different file types".

## 1. Intent

The owner wants to put images and files into notes the way other note apps do: paste an image, drag a file from Finder, or pick one. A note must stay plain Markdown that any tool (Obsidian, a text editor, GitHub) can read. So a file is **copied into the notes folder** and the note gets an ordinary Markdown link to it. Images show in the note. Other files show as one line that opens the file.

Done when, in a Markdown note:
1. ⌘V of a copied image (screenshot, image from a web page, image copied in Preview) puts the image under the cursor and shows it;
2. dragging one or more files from Finder onto the note puts them where they are dropped;
3. "/" → **File…** opens the macOS file picker and puts the chosen files under the cursor;
4. an image shows in the note, and a PDF or any other file shows as one line that opens in its macOS app.

## 2. Goals, non-goals, anti-goals

**Goals**

1. **Where files go:** `~/big-app-data/notes/attachments/`, one flat folder for all notes (as Obsidian's default). The folder is made on first use.
2. **File names:**
   - A dropped or picked file keeps its own name.
   - A pasted image has no name, so it gets `Pasted image YYYY-MM-DD HHMMSS.png` (local time; the extension follows the image type: png, jpeg → jpg, gif, webp, heic, tiff).
   - If the name is taken, ` 1`, ` 2` … goes before the extension (`photo 1.jpg`). An existing file is **never** overwritten.
   - Names are cleaned: no `/`, no `\`, no control characters, no leading `.`, at most 120 characters (the extension is kept). A name that is empty after cleaning becomes `file`.
3. **What the note gets** (standard Markdown, relative to the note):
   - Image (png, jpg, jpeg, gif, webp, heic, tiff, svg — see 6): `![](attachments/photo.jpg)` on its own line.
   - Any other file: `[report.pdf](attachments/report.pdf)` on its own line.
   - Spaces in the path are written as `%20` so every Markdown tool reads the link. The visible text keeps the real name.
   - Notes in sub-folders (for example `daily/2026-11-15.md`) get a correct relative path (`../attachments/photo.jpg`).
   - Several files at once: one line each, in the order given.
4. **Paste (⌘V):** if the clipboard holds an image file or image data, the editor attaches it and does not paste text. Otherwise ⌘V is the normal text paste. Files copied in Finder (⌘C on a file) and pasted are attached too, **if** the webview gives their contents (see §5, spike).
5. **Drop from Finder:** onto a note editor → attach at the drop point. Onto anything else (terminal, sidebar, Today, an empty area) → nothing happens and nothing is copied.
6. **"/" → File…** — a new row in the "/" menu ("File…", "Attach an image or file"). It opens the macOS file picker (several files allowed) and attaches the chosen files under the cursor.
7. **Show images:** under each line that holds only `![…](…)` pointing into the notes folder, the editor shows the image.
   - At most the editor's width and 480 px high, with a 6 px radius, and no border.
   - The Markdown line stays visible and editable. It fades like other marks when the cursor is not on it (the existing live look).
   - A missing or unreadable image shows one dim line, "Image not found: name". It does not crash.
   - Remote images (`![](https://…)`) are **not** loaded: no network from the notes webview (vision §6.3). The line stays plain text.
   - Images are loaded from Rust as `data:` URLs (the CSP already allows `data:` in `img-src` only), at most 20 MB each.
8. **Show other files:** a line that holds only `[name](attachments/…)` (any non-image file) shows as one row: a document icon and the name, styled like a link. One click opens the file (see 9). The plain text shows when the cursor is on the line.
9. **Open a file:** a click on a file row, or ⌘-click on an image, opens the file in its default macOS app (Preview for PDF and images, Pages for .pages, and so on), **only for a fixed list of document types** (pdf, images, txt, md, csv, rtf, doc, docx, xls, xlsx, ppt, pptx, pages, numbers, key, mp3, m4a, wav, mp4, mov, zip). For any other type the app shows the file in Finder (selected) and does not open it.
10. **Go to file (⌘P) and search:** an attachment found there opens with goal 9, not as an editor tab (today it fails, because the file is not text).
11. **Size:** a single file over 200 MB is refused with "name is too large (over 200 MB)." Nothing is copied.

**Non-goals**
- No image resizing, cropping, captions or alignment.
- No PDF pages inside the note (a PDF is a row that opens Preview).
- No moving or renaming of attachments by the app, no "unused attachments" cleanup, and no per-note sub-folders.
- **Deleting a note does not delete its attachments** (another note may link to them). *(Assistant's call; cleanup can come later.)*
- No Obsidian `![[file]]` embeds. They stay plain text.
- Dropping a file onto the terminal does not type its path (a later option).

**Anti-goals**
- A note that only big-app can read (custom syntax, a database of attachments, absolute paths).
- Any file leaving the machine. This feature makes no network requests.
- A UI command that copies or opens **any path the UI names**. The UI must never be able to read a file outside the notes folder into the notes folder (§3).
- An attachment that runs code when the owner clicks it (an `.app`, `.command`, `.sh`, or an executable).
- Losing data: no overwrite, and no partial file left behind after a failed copy.

## 3. Design (decided)

All file work is in Rust, in one new privacy-critical module, `src-tauri/src/attachments.rs`. The UI never sends a source path.

```text
Paste ⌘V (image bytes in the webview)
  UI  → attach_bytes(note, kind, bytes)            # raw binary invoke body
  Rust: write attachments/<free name> (temp file + rename) → returns the Markdown line(s)

Drop from Finder
  Tauri window event DragDrop{paths, position}  — in Rust, never in JS
  Rust keeps the paths under a one-time ticket (valid 30 s) → emits attach://dropped {ticket, x, y, count} to "main"
  UI  : is (x, y) inside a note editor?  no → forget it (ticket expires; nothing copied)
                                          yes → attach_drop(ticket, note) → Rust copies → Markdown lines
                                                inserted at view.posAtCoords(x, y)

"/" → File…
  UI  → attach_pick(note)
  Rust opens the macOS picker (tauri-plugin-dialog, Rust side) → copies → Markdown lines

Show / open
  attachment_data(note, link) → data: URL     # only inside the notes folder, ≤ 20 MB
  open_attachment(note, link)                  # only inside the notes folder; fixed type list, else reveal in Finder
```

Rules the module enforces (each one has a test that fails if it is broken):
1. Writes go **only** into `notes/attachments/`, through `PathGuard` with the notes folder as the only root, with a cleaned name and `create_new` (no overwrite). A failed write leaves no file.
2. `note` must be a `.md` path inside the notes folder. It need not exist yet: today's daily page is only written on its first save. It is only used to build the relative link.
3. A ticket is single-use and expires after 30 s. An unknown or used ticket copies nothing.
4. `attachment_data` and `open_attachment` percent-decode the link (`%20` → space), resolve it against the note's folder, and refuse anything outside the notes folder (`..`, absolute paths, symlinks out) and any URL with a scheme (`http:`, `file:`).
5. `open_attachment` opens only the listed types; the rest are revealed in Finder. Nothing is executed.

**Permissions:** the five commands (`attach_bytes`, `attach_drop`, `attach_pick`, `attachment_data`, `open_attachment`) are granted to the **main** webview only, added to the exact-grant list in `privacy_config.rs`. The capture window and browser webviews get none. **The CSP does not change.**

**Drag and drop:** Tauri's drag-drop stays on (the default), so the webview never receives the file contents or paths by HTML5 drop. Dockview's own tab dragging already works with it on macOS. The drop position from Tauri is in physical pixels of the window: divide by `devicePixelRatio` before `posAtCoords`.

**Dependencies:** none new. `tauri-plugin-dialog` (already used) for the picker; `objc2-app-kit` `NSWorkspace` (already used) to open a file and to reveal it in Finder; `chrono` (already used) for the pasted-image name. The open and reveal calls are macOS-only and stay in two small functions (see the "Windows later" note: keep mac-only code isolated).

**Editor side** (`src/notes/attachments.ts` + a widget in `livePreview.ts`): the paste handler, the drop-event listener, the "/" row, the image widget and the file-row widget. The image widget caches data URLs per path while the note is open.

**Undo:** an attach inserts its lines in one editor change, so ⌘Z removes the lines. The copied file stays in `attachments/` (no data is lost; see non-goals on cleanup).

## 4. Phases (one PR each)

1. **Rust:** `attachments.rs` with names, writes, tickets, data and open; the five commands; grants; tests for every rule in §3. No UI.
2. **Editor:** paste, drop, "/" → File…, image and file rows, ⌘P/search opening attachments. Headless check in the editor harness with a mocked bridge; the owner hand-checks in `pnpm tauri dev`.

## 5. Open points for the builder

- **Spike first (phase 2):** does WKWebView give file contents on ⌘V after ⌘C on a file in Finder? If it gives only a name or an icon, ⌘V of Finder files is dropped from goal 4 and the PR says so (drop and "/" → File… still cover Finder).
- HEIC images: WKWebView shows HEIC on macOS. If a test shows it does not, show HEIC as a file row instead.
- SVG is shown as an image through a `data:` URL in `<img>`, which does not run scripts in it. If that cannot be shown to hold, treat SVG as a file row.
- Exact icon, row spacing and fade follow the existing live look and `.superpowers/design/apple-DESIGN.md` (neutral greys, no blue).

## 6. Calls made by the assistant (owner to confirm)

1. One shared `attachments/` folder, not one folder per note.
2. Deleting a note keeps its attachments.
3. Standard Markdown links (`![](attachments/x.png)`), not Obsidian `![[x.png]]`; Obsidian reads both.
4. Opening runs only a fixed list of document types; anything else is shown in Finder.
5. Limits: 200 MB per file to attach, 20 MB per image to show.
