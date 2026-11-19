# Step 6 — Browser Workspace

**Date:** 2026-11-08
**Conforms to:** `2026-11-05-vision-design.md`:
- §8.6: browser with tabs, address bar, saving pages, and private mode;
- §6.3: page loads happen in the browser's own webviews, and those webviews have **no** IPC access to data commands.

**Approved prototype:** `.superpowers/brainstorm/25878-1794149996/content/browser-prototype-v4.html`, changed by the owner decisions in §1.

## 1. Intent

The browser is the place the owner goes to most ("browsing should be ⌘1"). They like **Brave**'s simplicity, horizontal tabs and safety check mark. They like **Arc**'s spaces and folders that "you can instantly go back to". They keep tabs open because they do not bookmark. Their Mac is "not that powerful". Above all: "keep things simple".

Owner decisions (2026-11-08):
- **Browser is its own workspace, first in the row: ⌘1.** Today ⌘2, Code ⌘3, Notes ⌘4, Habits ⌘5, Finance ⌘6.
- **Spaces** (Arc): one browser, several sets of tabs and folders.
- **Small horizontal tabs** (Brave). They get narrower so all of them always fit.
- **Safety mark** beside the address.
- **Folders are browser-only.** They are **not** notes: "my notes will get … a lot". ⌘S saves the page to a folder. A note is offered in the ⌘S box **only** when a note is open beside the page.
- **No automatic archiving of real pages:** "I go back to a lot of those tabs". Throwaway tabs are deleted automatically: searches, empty tabs and duplicates.
- **Ad and tracker blocker:** yes.
- **Not in this step:** extensions (WebKit cannot load them), a terminal in the browser (the Code workspace has one), picture-in-picture, two pages side by side, reading view, weather on Today.

## 2. Goals, non-goals, anti-goals

**Goals**
1. **Browser workspace (⌘1).**
   - **Toolbar, one row:** space switcher · back · forward · address field (safety seal, "saved" badge, reload) · ★ Save · Folders · Note beside.
   - **Tab row** below the toolbar.
   - **The page.**
2. **Spaces.**
   - The app starts with one space, "Personal".
   - The space menu has: switch (⌃1–⌃9), New Space (a name and one of 6 system colors, used for the dot only), Rename, and Delete. Delete asks first, and it removes that space's tabs and folders.
3. **Tabs.**
   - They are horizontal and small (29 px row, 11.5 px text, 14 px letter tile). They shrink to fit. When a tab is narrower than 48 px, only its tile shows.
   - New tab: ⌘T or +. Close: ⌘W or ×.
   - Right-click a tab for: Save to Folder…, Keep Awake / Let It Sleep, Duplicate Tab, Close Tab, Close Other Tabs.
   - Opening and closing animate the tab width.
   - **Undo** is offered after closing tabs, saving to a folder, and cleanup.
4. **Address field.**
   - When it does not have focus, it shows the host, or the search words for a search.
   - When it has focus (⌘L, or `/` while the focus is in the app's own controls), it shows the full URL.
   - Text that is not an address goes to a Google search (owner choice, 2026-11-15).
5. **Safety seal.**
   - **Check:** `https` with a valid certificate.
   - **"Not Secure":** `http`.
   - Certificate errors: WebKit refuses the page, and the app shows its own short error page.
   - Click the seal for a small popover: the connection state and the switch **"Block ads on this site"**.
6. **⌘S Save box.**
   - **List:** the note open beside the page comes first, if there is one. Then the current space's folders, with the last-used folder first. Type to filter. "New folder “x”" appears when no folder has that name.
   - ⇥ moves to an optional **thought**, and ↩ saves.
   - **Saving to a folder** stores the title, URL and thought, then closes the tab (with Undo).
   - **Saving to the note beside** adds `- [Title](url) — thought` to that note, and the tab stays open.
7. **Folders.**
   - The Folders button opens a menu: folder → its pages → click to open in a new tab, or "Open All in Tabs".
   - A new tab shows the space's folders as cards.
   - Right-click a page: Remove. Right-click a folder: Rename, Delete.
8. **Saved badge.**
   - In the address field: "In Rust", "1 note" or "In Rust · 1 note". It appears when the current URL (without the `#fragment`) is in a folder of any space, or appears in a note.
   - Click it to list those places. Click one to open that folder or open the note beside.
9. **Note beside.**
   - A note editor (the existing editor) opens at the right of the page. The divider between them can be dragged.
   - Choosing the note uses the existing go-to-file picker, limited to notes. The last note used opens by default.
10. **Sleeping tabs.**
    - Awake tabs are the visible tab, the 4 most recently used, and any tab set to "Keep Awake" (a small moon on the tab). All other tabs sleep: their webview is closed, and they keep only their title, URL and tile.
    - At start, only the visible tab of the active space loads.
    - A sleeping tab loads again when it is clicked.
11. **Cleanup.**
    - It runs at start and then each hour, in all spaces.
    - It deletes (without saving) tabs that have not been visible for 1 hour, are not kept awake, and are one of these:
      - **empty** (no URL or `about:blank`);
      - **a search page:** `duckduckgo.com` with `q`; `google.<tld>` or `www.google.<tld>` at `/search`; `bing.com` or `www.bing.com` at `/search`;
      - **a duplicate:** the same URL without `#fragment` within one space. The copy seen most recently stays, and the visible tab always stays.
    - Undo brings them all back.
12. **Ad and tracker blocker**, on by default.
    - It uses WebKit's content-blocker engine (`WKContentRuleList`). The rules are converted once from **EasyList + EasyPrivacy** and bundled in the app with their license notice. No list is downloaded at run time.
    - Each site can be switched off in the seal popover.
13. **Logins:** all spaces share one site-data store, so you sign in once for all spaces. *(Assistant's call: simple. Separate logins per space would need a separate WebKit data store for each space; that is a later option.)* Delete Space does not clear site data.
14. **Private tab.**
    - It is opened from the + right-click menu or the palette.
    - It shows "Private" in the address field and uses `incognito(true)`.
    - It is never stored, so it is gone after a restart.
    - It is never cleaned up by the rules above, and it **never sleeps**: sleeping would lose its login. It closes at quit.
    - Each private tab has its own session, so a login in one private tab does not carry over to another one. *(Assistant's call: that is how Tauri's `incognito` works; a shared private session is a later option.)*
15. **App shortcuts work while a page has focus.** A native menu accelerator takes the key before any webview sees it, so two groups are needed:
    - **App-wide menu items** (always on): ⌘1–⌘6, ⌘K, ⌘P, ⌘B and ⌘⇧F. These are already app shortcuts. **Workspaces switch with ⌘ only.** Today ⌃1–5 also switches workspaces (`Shell.tsx`), and that use of ⌃ is removed. *(Assistant's call: ⌃ is needed for spaces, and the terminal needs ⌃ keys.)*
    - **Browser-only menu items** (enabled only while the Browser workspace is active): ⌘T, ⌘W, ⌘L, ⌘S, ⌘R, ⌘[, ⌘] and ⌃1–⌃9. Rust enables and disables them when the workspace changes, so the editor (for example ⌘[ to indent) and the terminal keep these keys in other workspaces.
    - Each item sends one event to the main webview, which routes it. In the Browser workspace, ⌘S saves the note beside when its editor has focus, and otherwise it opens the Save box.
    - The menu also keeps the standard **Edit** items (Undo, Redo, Cut, Copy, Paste, Select All), or copy and paste stop working.
16. **Palette (⌘K) finds tabs:** open tabs in all spaces and saved folder pages appear as entries.
17. **Links in notes:** ⌘-click on an `http(s)` link in a note opens it in a new tab of the current space and switches to ⌘1.

**Non-goals (later):**
- extensions;
- downloads (they are blocked);
- file uploads;
- a history list;
- find in page;
- zoom;
- real favicons (letter tiles only, because fetching favicons would be a network call from Rust);
- picture-in-picture;
- pages side by side;
- reading view;
- syncing;
- the activity log (step 7);
- weather on Today.

**Anti-goals:**
- A web page that can call any app command, or read notes or data.
- The app closing a **real** page by itself. Only the §2.11 throwaway kinds close automatically.
- Browser folders, tabs or history leaking into Notes: no Markdown files are written unless the owner saves to the note beside.
- A private tab that leaves its URL anywhere on disk.
- Any outbound request made by the app, other than the page loads the owner starts. This includes the ad list, favicons and update checks.
- A loud UI. Follow `.superpowers/design/apple-DESIGN.md` and the app's dark tokens: neutral greys, the selected row is a faint white overlay, no blue fills, no emoji, and press `scale(.95)`.

## 3. How it works

**Native child webviews.**
- Tauri's `unstable` feature (`Window::add_child`) gives each awake tab one child webview, labelled `browser-<n>`, in the main window.
- The React workspace renders the toolbar, the tab row, and an empty page `div`. A `ResizeObserver` and window resizes send that `div`'s rectangle to Rust, which places the visible tab's webview over it.
- Webviews are hidden when:
  - the Browser workspace is not active;
  - the tab is not visible;
  - any app popover, menu, palette or toast covers the page. The native view always draws above the DOM, so popovers over the page area hide the webview while they are open.
- **Build task 1 is a spike:** one tab, address field and back/forward. The owner hand-checks it in the running app. If placement, flicker or crashes make it unusable, stop and ask the owner before switching to the fallback (a separate browser window).

**Rust module `src-tauri/src/browser/`** (privacy-critical):
- **Commands** (main webview only):
  - open, place (rect or hide), go (input), nav (back, forward, reload), close and focus;
  - adblock site on/off;
  - the browser data commands (below).
- **Checks:**
  - Ids match `^browser-[0-9]+$`.
  - `to_url`: a full `http(s)` URL is used as it is; text with no spaces and a dot gets `https://`; everything else becomes `https://www.google.com/search?q=<encoded>`.
  - `on_navigation` allows only web content: `http`, `https`, and the `about:`, `blob:` and `data:` schemes that iframes use (WebKit asks for every frame). App, asset and file URLs are refused.
  - `on_download` returns false.
  - `on_new_window` opens the link in the same tab.
- **Events:** back and forward use fixed `eval` strings (`history.back()`), and no other script goes into pages. The module sends `browser://page {id, url, title}` only to the main webview, when a load finishes and when the title changes.
- **Ad blocker:**
  - The rule JSON is compiled once with `WKContentRuleListStore` and cached in the app data folder.
  - It is attached to each webview's `WKUserContentController` via `with_webview`, using the `objc2-web-kit` crate (the same family as the `objc2-*` crates already used).
  - Sites that are switched off use a small extra list with `ignore-previous-rules` for those domains.
  - WebKit limits a list to about 150k rules, so the bundle is split if needed.
  - The conversion script and its source list versions are committed under `tools/adblock/`.
  - **License:** EasyList is GPLv3 / CC BY-SA 3.0, so its notice is shipped with the app. This is fine for personal use; the owner must check it before publishing the app.

**Storage: `~/big-app-data/browser.sqlite`**, written only by `browser/db.rs`:
- `spaces(id, name, color, ord)`
- `tabs(id, space, url, title, seen_ms, awake, ord)` (private tabs are never inserted)
- `folders(id, space, name, ord)`
- `pages(id, folder, title, url, thought, added_ms)`
- `adblock_off(host)`

It has a schema version and migration tests, in the same pattern as `money.sqlite`.

**Notes lookup for the badge:** a read-only command returns the notes whose text contains the URL. It may use the existing note index or scan the notes folder; this is the builder's choice, with a test. Saving to the note beside goes through the open editor (an insert at the end of the document followed by its normal save), so it never fights the editor.

**Capabilities:**
- `main.json` targets `"webviews": ["main"]`. This is already done on this branch, with a privacy test proving that no capability reaches `browser-*`.
- Tauri also refuses IPC from remote origins that no capability lists.
- New commands get their `allow-*` grants in `main.json` only, and `MAIN_PERMS` in `tests/privacy_config.rs` lists them.
- Privacy tests are added for these:
  - no `ureq` in the browser module;
  - the ad list path is bundled, not fetched;
  - private tabs are never written to `browser.sqlite`.

## 4. Build phases (each ends with an owner hand check)

1. **Spike:** the Browser workspace at ⌘1 with the shortcut shift, one tab, the address field, back, forward and reload, and the safety seal. This is the go or no-go point for child webviews.
2. **Tabs, spaces and storage:** tabs, spaces, sleeping and Keep Awake, `browser.sqlite`, the native menu accelerators and the Edit menu.
3. **Saving:** the ⌘S box, folders, the new-tab folder cards, Undo, cleanup, Note beside and the badge.
4. **Blocker and the rest:** the ad blocker, private tab, palette tab search and note link ⌘-click.

## 5. Known limits (accepted)

- `/` focuses the address field only when the focus is in the app's own controls. Inside a page, `/` belongs to the page; YouTube and GitHub use it.
- YouTube video ads are served from YouTube's own domains, so a rule list cannot block them reliably.
- Sign-in flows that need a popup window may fail, because new windows open in the same tab.
- A tab that wakes up loads its page again: the scroll position and unsent form text can be lost.
- Dockview is not used in the Browser workspace, so its panes cannot be dragged there. Note beside is the only split.

## 6. Calls the assistant made (owner to check)

- The first space is "Personal", and space colors are 6 system colors used only for the space dot.
- 4 recent tabs stay awake, and the idle time for cleanup is 1 hour.
- Duplicates are counted within one space, not across spaces.
- The Save box puts the last-used folder first. Saving to a folder closes the tab; saving to the note beside keeps it open.
- Search is Google (owner choice, 2026-11-15; was DuckDuckGo).
- Tiles are letters, with no favicons.
- The ad lists are bundled and updated only with app updates.
- Private tabs never sleep and are never cleaned up automatically. Each has its own session, and all of them close at quit.
- All spaces share logins.
- Workspaces switch with ⌘1–⌘6 only; ⌃ is for spaces.
- Phases 1–4 are separate PRs. If phase 1 fails, the fallback is a separate browser window, after the owner's OK.

## 7. Phase 2 addendum (2026-11-16)

**Approved prototype:** `.superpowers/brainstorm/18469-1794879150/content/browser-phase2-v2.html`.

Phase 2 builds §4 item 2: tabs, spaces, sleeping tabs and Keep Awake, `browser.sqlite`, and the menu shortcuts. This section records what changed after phase 1 merged, and the owner's decisions from the prototype. If this section and §1–§6 do not agree, this section is correct.

### 7.1 What is already done
- **Edit menu:** done in PR #12 (`src-tauri/src/app_menu.rs`).
- **⌘T and ⌘W:** these are already File menu items. They send `menu://new-tab` and `menu://close-tab`, and `tabAction()` (`src/shell/tabKeys.ts`) routes them by workspace. Phase 2 adds the Browser to `tabAction()`. Today it returns `null` for the Browser.
- **One page view:** `BrowserView.tsx` has one tab with the fixed id `1`. Phase 2 replaces this with the tab row.

### 7.2 Owner decisions (2026-11-16)
- **Keep Awake mark:** the tab's letter tile changes to a **yellow tile (`#ffd60a`) with a dark moon**. It shows in place of the letter, and it stays when the tab is narrow. This replaces the "small moon" in §2.10.
- **Sleeping tab:** a hollow letter tile (1 px outline, no fill) and a faint title. Sleeping happens automatically. The owner does not have to pin or mark tabs.
- **The owner keeps many tabs open** and does not pin tabs. Because of this, sleeping must work without help from the owner.

### 7.3 Calls the assistant made (owner to check)
1. **The 4 recent awake tabs are counted across all spaces.** Memory is shared by all spaces, so one limit is used for the whole browser.
2. **Today headlines open in a new tab** of the current space. Today they replace the page in the one tab. Phase 4 does the same for ⌘-click on a note link (§2.17).
3. **The tab right-click menu and the space menu are native macOS menus** (Tauri `Menu::popup`). Native menus draw above the page view, so the page does not have to hide while they are open.
   - New Space and Rename open a small box below the toolbar. The page hides while this box is open (the existing `covered` rule).
   - Delete Space asks with a native dialog (`tauri-plugin-dialog`, already installed).
4. **The phase 2 tab menu** has Keep Awake / Let It Sleep, Duplicate Tab, Close Tab and Close Other Tabs. "Save to Folder…" and Undo come in phase 3, with the Save box.
5. **The new-tab page is empty** in phase 2: the address field gets the focus. Folder cards come in phase 3.
6. **Delete Space removes its tabs.** It removes its folders too, from phase 3 on.

### 7.4 Menu shortcuts
These keys are menu items in phase 2, so they work while a web page has focus. Today ⌘1–⌘6, ⌘K, ⌘P, ⌘B and ⌘⇧F are a `keydown` listener in `Shell.tsx`, and they do nothing when a page has focus.
- **App-wide (always on):** ⌘1–⌘6, ⌘K, ⌘P, ⌘B, ⌘⇧F. The `keydown` listener for these keys is removed, so each key has one owner.
- **Browser only:** ⌘L, ⌘R, ⌘[, ⌘] and ⌃1–⌃9. Rust enables these items when the Browser workspace becomes active and disables them when it stops being active. Because of this, ⌘[ still indents in the editor, and ⌃ keys still go to the terminal.
- ⌘S comes in phase 3.
- Each item sends one event to the main webview, the same as `menu://new-tab`. The pure event map in `app_menu.rs` gets a test for each new item.

### 7.5 Storage and sleeping
- `browser.sqlite` holds `spaces` and `tabs` in phase 2, with the columns in §3. `folders`, `pages` and `adblock_off` come in their phases, each with a migration.
- `browser/db.rs` is the only writer. The UI calls commands; it does not keep its own saved copy.
- The `tabs.id` is the number in the webview label `browser-<id>`.
- **Sleep** closes the tab's webview (`browser_close`). The row in `tabs` stays.
- **At start**, only the visible tab of the active space opens a webview.
- The builder chooses how often `seen_ms` is written. It must be written at least when a tab becomes visible.

### 7.6 Tests for phase 2
- `db.rs`: schema version and migration test, the same pattern as `money.sqlite`. Delete Space removes its tabs.
- The awake rule as a pure function: the visible tab, plus the 4 most recent, plus Keep Awake tabs.
- The menu event map, and the list of Browser-only items.
- The privacy test checks that no `ureq` is in the browser module. The test that private tabs are never stored comes in phase 4, with private tabs.

### 7.7 Open (watch in daily use)
- **Many tabs:** the owner keeps many tabs open. At about 25 tabs in a space, each tab shows only its letter, and letters repeat. Phase 2 keeps the §2.3 rule. If this is a problem in daily use, the palette tab search (phase 4) or a change to the tab row is the next step.
- **Phase 1 hand check:** the owner has not yet reported whether the page view stays in place on resize, workspace switch and palette open. Phase 2 starts more page views, so this check must be done before the phase 2 hand check.

## 8. Phase 3a addendum (2026-11-16)

**Approved prototype:** `.superpowers/brainstorm/18469-1794879150/content/browser-phase3.html` (the owner said "go ahead with 3a" after trying it).

Phase 3 (§4 item 3) is split into two PRs (owner decision, 2026-11-16):
- **3a (this section):** the ⌘S Save box, folders, the new-tab folder cards, the folder part of the saved badge, Undo, and cleanup.
- **3b (later):** Note beside, saving to the note beside, and the "1 note" part of the badge.

If this section and §1–§7 do not agree, this section is correct.

### 8.1 What 3a builds (from §2)
- §2.6 Save box, without the note row. Saving to a folder stores the title, URL and thought, then closes the tab.
- §2.7 Folders: the Folders button, the new-tab folder cards, Remove a page, Rename and Delete a folder.
- §2.8 Saved badge, folders only: "In Rust" or "In 2 folders". It shows when the current URL (without `#fragment`) is in a folder of any space.
- §2.3 Undo after closing tabs (×, ⌘W, Close Other Tabs), after saving to a folder, and after cleanup.
- §2.11 Cleanup, with the rules as written there.

### 8.2 Calls the assistant made (owner to check)
1. **The Folders button and the badge open native macOS menus**, the same as the tab and space menus in phase 2. Each folder is a submenu that lists its pages and "Open All in Tabs". Native menus draw above the page, so the page does not have to hide.
   - Because a native menu item cannot be right-clicked, **Remove, Rename and Delete are on the folder cards** of a new tab. Right-click a card or a page on a card to get them. Rename edits the folder name in place on the card.
2. **The Save box is an app popover** (it has text fields), so the page hides while it is open, the same as the palette.
3. **⌘S is a Browser-only menu item**, like ⌘L. It opens the Save box only when the visible tab has a page.
4. **Folders belong to a space.** The Save box and the cards show the current space's folders. The badge looks in all spaces.
5. **"Last-used folder first"** uses a `used_ms` column that is set each time a page is saved to the folder.
6. **Undo is one toast in a thin strip between the tab row and the page** (the native page view draws above the app's own UI, so a toast over the page would be hidden). It stays for 6 seconds. A new toast replaces the old one. Undo reopens a closed tab at its old place with the same address, as a new tab (it loads again). Undo of a save also removes the saved page, and it removes the folder if the save created it.
7. **Delete Folder asks first** with a native dialog, and it removes the folder's pages. It has no Undo.
8. **Cleanup runs** when the Browser starts and then each hour, and it shows a toast with Undo only when it closed something.
9. **Folder pages in Open All in Tabs** open after the visible tab, in the folder's order (newest first).

### 8.3 Storage
`browser.sqlite` schema version 2 adds:
- `folders(id, space, name, ord, used_ms)`
- `pages(id, folder, title, url, thought, added_ms)`

Delete Space also deletes the space's folders and their pages (§2.2).

## 9. Phase 3b addendum (2026-11-16)

**Prototype:** `.superpowers/brainstorm/18469-1794879150/content/browser-phase3.html` (the Note button, the note row in the Save box, and "1 note" in the badge). The owner said "merged, continue" after 3a.

Phase 3b builds the rest of §4 item 3: §2.9 Note beside, the note row of the §2.6 Save box, and the note part of the §2.8 badge. If this section and §1–§8 do not agree, this section is correct.

### 9.1 What 3b builds
- **Note beside:** a **Note** button at the right of the toolbar, after Folders, opens a note editor at the right of the page. A divider between them can be dragged. The page view gets narrower; nothing draws over it.
- **The editor is the Notes editor.** Its core (CodeMirror, live look, lists, slash menu, links, attachments, autosave, "Changed on disk") moves out of `EditorPane` into one shared component. The Notes workspace and Note beside both use it, so they behave the same.
- **Choosing the note:** the note name at the top of the panel opens the go-to-file picker, limited to notes. The last note used opens by default.
- **⌘S** saves the note beside when its editor has focus. Otherwise ⌘S opens the Save box (§2.15).
- **The Save box** lists the note beside first, under "Note beside", when the panel is open. Saving to it adds `- [Title](url) — thought` at the end of the note (without " — thought" when there is no thought) and saves the note. **The tab stays open.** A toast "Added to <note>" offers Undo, which removes that line if it is still unchanged.
- **The badge** also counts notes whose text contains the page address (without `#fragment`): "In Rust · 1 note", "2 notes". Its menu lists the folders as before, then each note with "Open Beside".

### 9.2 Calls the assistant made (owner to check)
1. **The notes lookup uses the existing note index** (`index/`), read only: a note matches when one of its thoughts contains the address text. No new file is read or written.
2. **The panel's width and the last note** are remembered in the webview's local storage. Width: from 240 px to 60 % of the Browser width; default 360 px. The note path is a file name, kept in the webview's local storage on this Mac, the same as the saved pane layout.
3. **A `[[link]]` clicked in the note beside opens that note beside**, in place of the current one. A `#tag` opens its timeline in the Notes workspace, as today.
4. **The picker hides the page while it is open**, the same as ⌘P.
5. **The panel stays open across tabs and spaces** until the Note button closes it.

## 10. Phase 4a addendum (2026-11-18)

Phase 4 (§4 item 4) is split in two PRs (assistant's call, same as phase 3):
- **4a (this section):** private tabs (§2.14), the palette finds tabs and saved pages (§2.16), and ⌘-click on a web link in a note (§2.17).
- **4b (later):** the ad and tracker blocker (§2.12). It needs a new crate (`objc2-web-kit`) and a bundled rule list, so it gets its own spec check and PR.

If this section and §1–§9 do not agree, this section is correct.

### 10.1 Private tabs
- **Open one** from the + button's right-click menu ("New Private Tab") or the palette ("New private tab"). It opens after the visible tab's group, at the end of the current space's tabs, and becomes visible.
- **It lives in memory only.** It is never written to `browser.sqlite`, and Rust refuses to store a private tab's address or title even if asked. It is gone after a restart.
- **Ids:** private tabs use ids from 2 000 000 000 up, so they never meet a stored tab id. Their webview label is `browser-<id>` as usual and is opened with `incognito(true)`, so each private tab has its own session.
- **Look:** the address field shows a "Private" label before the host. The tab tile is dark with a light outline, so private tabs are easy to see.
- **Rules:** a private tab never sleeps and is never cleaned up. It cannot be saved to a folder or a note (★ Save, ⌘S and "Save to Folder…" are off for it), and its address is not looked up for the badge. Keep Awake is not shown. Duplicate makes another private tab. Closing it has no Undo (nothing is kept).

### 10.2 Palette
- **Open tabs** of all spaces (stored and private) and **saved folder pages** appear in ⌘K as entries: "<title> — <space>" for a tab, "<title> — <folder>" for a saved page. Choosing a tab shows the Browser and that tab; choosing a saved page opens it in a new tab.
- The palette gets these from a small in-memory store that the Browser view keeps up to date. Nothing new is stored.

### 10.3 Links in notes
- ⌘-click on a web address in a note (a Markdown link `[text](https://…)`, `<https://…>`, or a bare `https://…`) opens it in a new Browser tab of the current space and shows the Browser (§2.17). This works in the Notes workspace and in Note beside. Only `http` and `https` addresses open.

## 11. Phase 4b addendum: ad and tracker blocker (2026-11-18)

Owner decision (2026-11-18): build the blocker with **EasyList + EasyPrivacy** and the **`objc2-web-kit`** crate. The owner checks the list licence (GPLv3 / CC BY-SA 3.0) before the app is ever published; personal use is fine.

If this section and §1–§10 do not agree, this section is correct.

### 11.1 How it works
- **Bundled raw lists, converted in Rust.** `src-tauri/adblock/easylist.txt` and `easyprivacy.txt` are committed as downloaded, with `src-tauri/adblock/LICENSE.md` (the lists' licence notice and the download date). They are compiled into the app (`include_str!`). Nothing is downloaded at run time. *(Assistant's call: §3 said "converted once … bundled"; converting the plain lists in Rust keeps the repo small and the converter testable. The converted JSON is never committed.)*
- **The converter** (`browser/adblock/convert.rs`, pure, tested) turns Adblock Plus syntax into WebKit content-blocker rules. It supports: `||domain^` and plain URL patterns, `|` anchors, `*` and `^`; the options `third-party`, `~third-party`, `script`, `image`, `stylesheet`, `font`, `media`, `xmlhttprequest`, `subdocument`, `domain=`; `@@` exceptions; `##selector` element hiding (generic and per domain); and `#@#` exceptions, which keep a selector out of the generic hiding list. Every other rule (regex rules, `$redirect`, `$csp`, `$removeparam`, `#?#`, `#$#` and so on) is skipped. The output is split into lists of at most 50 000 rules. Because an exception only acts inside its own list, **every network list ends with all the exception rules**. Element-hiding rules go in separate lists, so one bad selector cannot break network blocking.
- **Compiling:** each list has the identifier `adblock-<hash>-<n>of<k>`. `<hash>` is one FNV-1a hash of both list files and the converter's source, so any change to the lists or the converter gives new identifiers. At start, on the main thread, the app asks WebKit's `WKContentRuleListStore` once for its stored identifiers. It removes the stored `adblock-` lists with another hash. When all `k` current lists are stored, it only looks them up: no converting. Otherwise it converts the lists on a background thread (this takes seconds), and WebKit compiles the missing lists. WebKit keeps compiled lists on disk, so later starts are fast. Until the lists are ready, pages load without blocking.
- **Attaching:** every browser tab, private tabs included, gets the lists through its `WKUserContentController` (Tauri's `with_webview`). A new tab opens at `about:blank`, gets the lists, and then goes to its address, so its first page load is also blocked.
- **Per site off:** clicking the safety seal opens a small native menu with a check item **"Block Ads on This Site"** (on by default). Turning it off stores the host in `browser.sqlite` (`adblock_off(host)`, schema v3) and reloads the page. **A page whose host is switched off gets no lists**: Rust decides this at each navigation (before the load starts) by removing or adding the lists on that tab's `WKUserContentController`. *(Assistant's call, 2026-11-18: WebKit applies `ignore-previous-rules` only inside one list, so a separate "allow" list cannot switch other lists off.)*
- **Not in 4b:** a count of blocked items, cosmetic filters beyond `##`, list updates inside the app. YouTube video ads stay a known limit (§5).

### 11.2 Dependencies
- `objc2`, `objc2-web-kit` and `block2` become direct dependencies. They are already in `Cargo.lock` (Tauri's webview uses them), so the build gets no new crate.
