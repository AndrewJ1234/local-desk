# Browser Phase 4a (Private Tabs, Palette, Note Links) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Private tabs that are never stored; ⌘K finds open tabs and saved pages; ⌘-click on a web link in a note opens it in the Browser.

**Architecture:** Private tabs are a small in-memory list in `BrowserView`, merged into the stored `BrowserData` for display by a pure function; their ids start at 2 000 000 000, and Rust opens them `incognito` and refuses to store them. A tiny in-memory store (`src/browser/store.ts`) lets the palette read tabs and pages and ask the Browser to show a tab. A pure helper finds the web link under the pointer in note text.

**Tech Stack:** Tauri 2, React/TypeScript, CodeMirror 6, cmdk, vitest.

**Spec:** `docs/superpowers/specs/2026-11-08-step6-browser-design.md` §2.14, §2.16, §2.17 and **§10 (phase 4a addendum; §10 wins)**.

## Global Constraints

- Privacy-critical: `src-tauri/src/browser/*`. **A private tab's address or title must never reach `browser.sqlite`** — guarded in Rust, tested. No new commands, no new grants, no new dependencies, no network code.
- `PRIVATE_BASE = 2_000_000_000` (same value in Rust and TS). `is_private(id) = id >= PRIVATE_BASE`.
- Commits: **fewer than 5 hand-written files each (hard rule)**; each type-checks alone; conventional; trailer `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Cargo from `src-tauri/` with `CARGO_TARGET_DIR=/Users/ganggang/coding_projects/big-app/src-tauri/target`; `rustfmt --edition 2024` only on changed files; clippy: no warnings in touched files.
- UI: `.superpowers/design/apple-DESIGN.md`, app dark tokens, neutral greys, no blue fills. Private tile: background `#3a3a3c`, text `var(--text)`, `inset 0 0 0 1px var(--muted)`. Address "Private" label: 11 px, weight 600, `var(--muted)`, on `rgba(255,255,255,.08)`, radius 5 px, before the host.
- Palette entry text: tab → `<title or host> — <space name>`; saved page → `<title or url> — <folder name>`. Private tabs show `<title> — Private`.

## Review Focus

1. **No private address or title is ever written to disk** — not by page-load/title events (Rust guard), not by Save/⌘S/badge (UI off), not by Undo, not by cleanup or palette (in-memory only) (Rust test + hand check).
2. **Stored-tab code paths never receive a private id** (`browserTabSeen`, `browserTabDelete`, `browserTabAdd`, `browserSave`): every mutation branches on `isPrivate` (TS review + hand check: close, duplicate, Close Other Tabs, switch).
3. **A private tab is never put to sleep and never cleaned up** (pure test on the merged awake set / cleanup input).
4. **⌘-click on a non-web link** (`file:`, `javascript:`, a `[[note]]`) does not open the Browser (pure test).
5. **The palette shows current data** after tabs change while it is closed (store updated on every `setData` and private-list change).

---

### Task 1: Rust: private webviews and the storage guard

**Files:**
- Modify: `src-tauri/src/browser/mod.rs`, `src-tauri/src/browser/tabs.rs`

**Interfaces:**
- Produces: `pub const PRIVATE_BASE: u32 = 2_000_000_000;` and `pub fn is_private(id: u32) -> bool` in `mod.rs`; `browser_open` builds the webview with `.incognito(is_private(id))`; in `tabs.rs`, `fn should_store(id: u32, url: &str) -> bool { !is_private(id) && storable(url) }` and `save_page` returns at once for a private id (it saves neither the url nor the title).
- [ ] **Step 1: Failing tests** (`tabs.rs` tests): `private_tabs_are_never_stored` — `should_store(PRIVATE_BASE, "https://a.com")` is false, `should_store(PRIVATE_BASE + 5, "https://a.com")` false, `should_store(7, "https://a.com")` true; and a test that `save_page`'s early return covers titles — make the decision a pure `fn store_decision(id, url) -> (bool /*url*/, bool /*title*/)` if needed so both are tested.
- [ ] **Step 2:** Run `cargo test --lib browser` → FAIL. **Step 3:** implement. **Step 4:** tests + clippy on touched files pass; rustfmt the two files. The privacy_config browser test (fixed eval/emit, no ureq) must still pass: `cargo test --test privacy_config`.
- [ ] **Step 5: Commit** `feat: private browser tabs open incognito and are never stored`.

### Task 2: Pure helpers: private tabs, palette entries, web links

**Files:**
- Create: `src/browser/privateTabs.ts`, `src/browser/privateTabs.test.ts`, `src/notes/webLink.ts`, `src/notes/webLink.test.ts`

**Interfaces:**
- Produces:
  - `privateTabs.ts`: `export const PRIVATE_BASE = 2_000_000_000;` `isPrivate(id: number): boolean`; `withPrivate(d: BrowserData, priv: Tab[]): BrowserData` (private tabs appended after the stored tabs of their own space, keeping each space's order; spaces/folders/pages unchanged); `nextPrivateId(priv: Tab[]): number` (`PRIVATE_BASE` when empty, else max + 1); `paletteEntries(d: BrowserData, priv: Tab[]): { kind: "tab" | "page"; id: number; url: string; text: string }[]` (tabs first, in space order then tab order; then saved pages; text per Global Constraints; empty tabs skipped).
  - `webLink.ts`: `webLinkAt(text: string, pos: number): string | null` — the `http(s)` URL of a Markdown link `[x](url)` (the URL part, also when clicking on `x`), an autolink `<url>`, or a bare `https?://…` (ending at whitespace or `)` `>` `]`), when `pos` is inside it; otherwise null. Never returns non-`http(s)` URLs.
- [ ] **Step 1: Failing tests:** `withPrivate` orders two spaces correctly; `nextPrivateId`; `paletteEntries` texts for a stored tab, a private tab (`— Private`), a saved page, and skips an empty tab; `webLinkAt` for each link form, click on the link text of `[x](url)`, a position outside any link → null, `[x](file:///etc)` → null, `<javascript:alert(1)>` → null, `[[note]]` → null.
- [ ] **Step 2–4:** run → FAIL, implement, run → PASS; `npx tsc --noEmit` clean.
- [ ] **Step 5: Commit** `feat: rules for private tabs, palette entries and web links in notes`.

### Task 3: Private tabs in the Browser

**Files:**
- Modify: `src/browser/BrowserView.tsx`, `src/browser/TabRow.tsx`, `src/browser/menus.ts`, `src/styles.css`

**Interfaces:**
- Consumes: Task 1 (Rust `incognito`, guard), Task 2 helpers.
- Produces:
  - BrowserView: `const [priv, setPriv] = useState<Tab[]>([])` plus a `privRef`; every render and every rule (`awakeIds`, `syncPlan`, `visibleTabId`, TabRow) uses `view = withPrivate(data, priv)`; **cleanup keeps using the stored `data.tabs` only**. Private tabs are always in the awake set (add their ids).
  - `newPrivateTab()` (one `run` step): id = `nextPrivateId`, `{ id, space: current space, url: "", title: "", seen_ms: Date.now(), keep_awake: false }`, becomes visible, address field focused. Opening a URL in it calls `browserOpen(id, url, rect)` as for stored tabs (Rust adds incognito).
  - Branch on `isPrivate(id)` in: switching (no `browserTabSeen`; update its `seen_ms` locally), close (remove from `priv` + `browserClose(id)`; no Undo toast), Close Other Tabs (private tabs of that space close too, without Undo), duplicate (a new private tab with the same URL), `apply`'s seen stamping (skip private ids), page events (`browser://page` updates `priv` for private ids).
  - Off for a private visible tab: ★ Save button and ⌘S box, "Save to Folder…" and "Keep Awake" in the tab menu, the badge lookup.
  - TabRow: private tiles get class `private`; the + button gets `onContextMenu` → `plusMenu(() => newPrivateTab())` (native menu in `menus.ts`, one item "New Private Tab").
  - Address field: the "Private" label (Global Constraints) before the host when the visible tab is private.
- [ ] **Step 1:** Implement with the branches above. Split into commits of < 5 files if needed.
- [ ] **Step 2: Verify** `npx tsc --noEmit`, `npx vitest run`. Hand checks (NOT RUN by the worker): open a private tab, sign in to a site, open a second private tab → not signed in; restart → private tabs gone and `browser.sqlite` has no row with their address (`sqlite3 ~/big-app-data/browser.sqlite "select url from tabs"`); Save and ⌘S are off on it; it never shows a hollow tile; Close has no Undo.
- [ ] **Step 3: Commit** `feat: private tabs in the Browser`.

### Task 4: The palette finds tabs and saved pages

**Files:**
- Create: `src/browser/store.ts`
- Modify: `src/browser/BrowserView.tsx`, `src/palette/Palette.tsx`, `src/palette/commands.ts`

**Interfaces:**
- Produces:
  - `store.ts`: `export const browserStore = { entries(): Entry[]; show(tabId: number): void; open(url: string): void; newPrivate(): void }` backed by module variables that BrowserView sets through `setBrowserEntries(entries)` and `setBrowserActions({ show, open, newPrivate })` (called on every data/private change and on mount). Before the Browser has mounted, `entries()` is `[]` and actions do nothing.
  - Palette: when not asking for input, after the commands list a "Tabs" group and a "Saved pages" group with `browserStore.entries()` (cmdk filters by the entry text). Choosing a tab: `shell.switchWorkspace("browser")` then `browserStore.show(id)`; a page: `openInBrowser(url)`.
  - `commands.ts`: `{ id: "new-private-tab", label: "New private tab", run: () => { shell.switchWorkspace("browser"); browserStore.newPrivate(); } }`.
- [ ] **Step 1:** Implement. **Step 2: Verify** tsc, vitest. Hand checks (NOT RUN): ⌘K, type part of a tab title → Enter shows it (also from another workspace); type a saved page title → opens in a new tab; "New private tab" works.
- [ ] **Step 3: Commit** `feat: the palette finds open tabs and saved pages`.

### Task 5: ⌘-click a web link in a note

**Files:**
- Modify: `src/notes/editorLinks.ts`

**Interfaces:**
- Consumes: Task 2 `webLinkAt`; `openInBrowser` from `src/browser/open.ts`.
- Produces: in the existing ⌘-mousedown handler, after the `[[link]]` and `#tag` checks, `const url = webLinkAt(text, pos); if (url) { openInBrowser(url); e.preventDefault(); return true; }`. The ⌘-held link look (existing `mod-held` class) also marks web links if the decoration code already finds links by a function — extend it only if it is a one-line change; otherwise leave the look as is.
- [ ] **Step 1:** Implement. **Step 2: Verify** tsc, vitest. Hand checks (NOT RUN): in Notes and in Note beside, ⌘-click on `[x](https://…)`, `<https://…>` and a bare `https://…` → the Browser shows it in a new tab; ⌘-click on `[[note]]` still opens the note.
- [ ] **Step 3: Commit** `feat: ⌘-click a web link in a note opens it in the Browser`.

### Task 6: PR and owner hand check

- [ ] PR to `dev`: what changed; the privacy guard in plain language ("private tabs are never written to browser.sqlite; Rust refuses even if asked"); test output; the hand checks from Tasks 3–5.
