# Step 6 — Browser Pane, Put Away, and Tab Cleanup

**Date:** 2026-11-08
**Conforms to:** `2026-11-05-vision-design.md` §8.6 (browser: tabs, address bar, bookmarks, private mode, save a page into notes) and §6.3 (browser-pane exception: page loads happen in the pane's own webview, and that webview has **no** IPC access to data commands).

## 1. Intent

The owner keeps many tabs open and does not bookmark. Owner's words (2026-11-08): they want a way to "just save it without keeping … too many tabs open". They go back to old tabs "for a couple weeks", so the app must **not** archive real pages automatically. But "simple Google searches", "new tabs" and "duplicates" can be **deleted automatically**.

Done when the owner can:
1. Open a browser tab beside a note.
2. Read a page.
3. Click **Put away**, and see the page as a link in `Put away.md`.
4. Click that link later, and see the page open again.
5. See that old search tabs, empty tabs and duplicate tabs are gone after an hour, while the real tabs stay.

## 2. Goals, non-goals, anti-goals

**Goals**
1. A `browser` pane kind. Like a terminal or an editor, it opens in the Code or Notes workspace, can split beside other panes, and is a dockview tab. Each browser tab is one pane.
2. The pane header has back, forward, reload, an address field, **Put away**, and a "private" marker on private tabs.
3. **Put away:** this adds `- [Title](url)` under today's date heading in `notes/Put away.md`, and then closes the tab. The palette has **Put away all browser tabs**.
4. **Tab cleanup:** this deletes tabs that are not saved anywhere: empty tabs, search result pages, and duplicate tabs (§4).
5. **Private tab:** cookies and storage are not kept. Private panels are removed from the layout JSON before it is saved, so their URL and title never go to disk, and they are not restored at the next start. Put away still works when the owner clicks it.
6. A ⌘-click (the same gesture as wikilinks) on an `http(s)` link in a note opens the page in a browser pane beside the note. This works for `[text](url)` links and for bare URLs. *(Assistant's call.)*

**Non-goals (later)**
- A bookmark list or folders. Put away does this job. *(Assistant's call.)*
- Downloads: they are blocked. File uploads, the history list, find-in-page, zoom, and devtools.
- App shortcuts while a web page has keyboard focus (see §6, known limits).
- Activity log reporting (step 7). Private tabs will be skipped there.
- Weather on Today (owner: "later").

**Anti-goals**
- A web page that can call any app command, or read notes or data. (Invariant 2 and vision §6.3.)
- A real page closed by the app without the owner's action. Only the §4 throwaway kinds close automatically.
- A private tab that leaves its page address in the saved layout or on disk, unless the owner clicks Put away.
- Navigation to a scheme other than `http`/`https` (for example `file:`, `tauri:` or `javascript:`). `about:blank` is the only exception.

## 3. How it works

**Native child webview.** Tauri's `unstable` feature adds `Window::add_child`. Each browser pane has one child webview, labelled `browser-<n>`, in the main window. The React pane renders the header and an empty body `div`. A `ResizeObserver` and the window resize event send the body's position and size to Rust, which places the webview over that area. The webview is hidden when:
- its dockview panel is not visible,
- its workspace is not active (the rectangle is empty),
- or the ⌘K or ⌘P palette is open (the native view always draws above the DOM).

The webview is made the first time its pane becomes visible, so restored tabs do not all load at start. It is closed when its pane closes.

**Rust module `src-tauri/src/browser/`** (privacy-critical). Commands are callable from the main webview only:
- `browser_open(id, input, private, rect)`, `browser_place(id, rect | null)` (null hides it), `browser_go(id, input)`, `browser_nav(id, "back" | "forward" | "reload")` and `browser_close(id)`.
- `put_away(title, url)`.
- `id` must match `^browser-[0-9]+$`.
- `input` goes through `to_url`:
  - a full `http(s)` URL is used as it is;
  - text with no spaces and a dot (for example `example.com/x`) gets `https://`;
  - all other text becomes a DuckDuckGo search (`https://duckduckgo.com/?q=` with the text encoded).
- Every webview gets `on_navigation` (only `http`/`https`/`about:blank`), `on_download → false`, and `on_new_window` (the link opens in the same tab).
- Private tabs use `incognito(true)`.
- Back and forward call `history.back()` and `history.forward()` with fixed `eval` strings. No other script is put into pages.
- The module sends `browser://page {id, url, title}` to the main webview only (`emit_to("main", …)`), when a page load finishes and when the title changes.

**Put away file** (`notes/Put away.md`, written only by `browser::put_away`, with a lock and the path guard, as captures use):
```
# Put away

## 2026-11-08
- [Title of page](https://example.com/a)
```
- The newest date heading goes first, under the title.
- In the title, `[` and `]` are escaped and newlines become spaces.
- The URL must be `http(s)`, and spaces and `)` are encoded.
- If the title is empty, the link text is the page host.
- The note is a normal note, so search, the timeline and the thought map pick it up.

**Capabilities.**
- `capabilities/main.json` changes from `"windows": ["main"]` to `"webviews": ["main"]`. A window match grants every webview in that window, and that would include the browser webviews.
- No capability matches `browser-*`, and none has `remote`. Tauri also refuses IPC from a remote origin that no capability lists, so the protection has two layers.
- The browser commands get `allow-*` grants in `main.json` only.

## 4. Tab cleanup (TypeScript, pure function with tests)

A browser pane's params are `{ kind: "browser", url?, private?, seen }`. `seen` is the last time the tab was visible, in ms. For private tabs, `url` is never written.

Cleanup runs once when the app starts and then each hour. It closes, **without saving**, every browser tab that is not visible now and has `seen` more than 1 hour ago, if one of these is true:
- **empty:** there is no `url`, or it is `about:blank`;
- **search page:**
  - host `duckduckgo.com` with a `q` parameter;
  - host `google.<tld>` or `www.google.<tld>` with path `/search`;
  - host `bing.com` or `www.bing.com` with path `/search`;
- **duplicate:** its URL (without the `#fragment`) is the same as another browser tab's URL, in **either** workspace (Code and Notes are checked together). The copy with the newest `seen` stays, and the visible tab always stays. *(Assistant's call: the page stays open in the other tab.)*

The 1-hour rule also applies at start, because `seen` comes from the saved layout. So a search that was closed in the middle of use stays until it is an hour old. The tab that the owner is looking at never closes.

## 5. Where things live

- `src-tauri/src/browser/mod.rs` (commands and webviews), `url.rs` (`to_url`, scheme check) and `put_away.rs` (file format). Each has unit tests.
- `src/browser/BrowserPane.tsx`, `cleanup.ts` and `cleanup.test.ts`, plus a small module for the "hide under overlays" state.
- `PaneParams`, `paneTitle`, `COMPONENTS`, the palette commands and the link click in `editorLinks.ts` are each extended in place.
- `tests/privacy_config.rs`:
  - the main capability targets `webviews: ["main"]` and no window;
  - no capability pattern matches `browser-1`;
  - `MAIN_PERMS` lists the new grants.

## 6. Known limits (accepted for this step)

- When a web page has keyboard focus, ⌘K, ⌘1–5 and the other app shortcuts go to the page. A click on the address field gives them back. Fix later with native menu accelerators.
- Dockview drag targets under a browser page cannot be seen while a tab is dragged.
- The address field shows the URL from the last finished load, not each redirect step.

## 7. Calls the assistant made (owner to check)

- Put away replaces bookmarks. Its file is one Markdown note, with the newest day first.
- The cleanup rules use a 1-hour idle time. The search engines are DuckDuckGo, Google and Bing. Plain-text addresses go to DuckDuckGo.
- Downloads are blocked, and new-window links open in the same tab.
- Private tabs are not restored after a restart.
- The page webview is placed over the pane (Tauri `unstable` multiwebview). The first build task is a working pane with no extras, which the owner hand-checks in the running app. If it is too unstable (wrong position, flicker, crashes), the builder stops and asks the owner before switching to the fallback, a separate browser window.
