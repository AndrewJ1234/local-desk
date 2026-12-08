# big-app — Vision

**Date:** 2026-11-05
**Status:** Vision (umbrella doc). Each build step gets its own detailed spec that must conform to this one.

## 1. What this is

A single desktop app that replaces the cluster of apps used while coding — code editor, terminal, browser, note-taking (Obsidian-style), and finance tracker — and ties them together as a **second brain**: a place to capture thoughts, journal, and understand one's own thinking and digital habits.

The owner owns it end to end — planning, direction, and review — with AI writing the code. It is a long-running learning project (how to plan and steer a big codebase) and a daily driver.

## 2. Why

1. **Learn to build something big.** The process — structuring, sequencing, and maintaining a large codebase — matters as much as the result.
2. **Trust.** Every line that touches personal data lives in the owner's own repo, where they can read and review it. No telemetry, no accounts, no data sold to anyone.
3. **Less clutter.** One window instead of many; less context switching; somewhat lower RAM than running VS Code + Obsidian + a browser separately (note: browser tabs dominate memory regardless, so savings are modest).
4. **Self-understanding.** See one's own thought process, work, and digital habits over time; make journaling low-effort enough to actually happen.

## 3. Goals

- One window with splittable panes hosting: terminal, code/Markdown editor, notes, journal, budget, browser, and (later) markets.
- The terminal can run AI coding tools such as **opencode**, so the app can be developed from inside itself.
- Notes are the hub: anything (note, code file, web page, purchase, later a stock) can be linked from a note and show what links back to it.
- Quick capture from anywhere with one keystroke.
- One search across notes, saved pages, code, and budget entries.
- Voice journaling with **on-device** transcription and well-timed nudges.
- A local activity log that shows digital habits without recording anything sensitive.
- Hand-entered purchases and per-category monthly budgets.
- (Later) Stock prices, news, X sentiment, and AI-generated stock pitches with sources.

## 4. Non-goals

- Writing low-level engines from scratch: no custom web renderer, terminal emulator core, or text-editing engine. Use vetted open source (see §7).
- Cloud sync, accounts, multi-user, or mobile apps.
- Bank account linking / automatic transaction import.
- Placing trades. The app never executes trades.
- Cross-platform polish. macOS is the target; other OSes are not a goal.

## 5. Anti-goals (failure even if it "works")

- Any personal data (notes, journal, voice, activity log, budget, holdings) leaving the machine without an explicit, per-feature opt-in by the owner.
- An activity log that records sensitive sites, page contents, typed input, terminal commands, or budget amounts.
- Dependencies the owner can't reasonably inspect: large, opaque, or unmaintained dependency trees.
- Six half-finished modules. Every build step must ship something usable daily before the next starts.
- AI stock pitches presented without traceable sources, or AI-reported prices treated as truth.

## 6. Privacy rules (system invariants)

These apply to every module and every future spec.

1. **Local-first storage.** All personal data lives in a local data folder on the owner's machine, in open formats: notes and journal as plain `.md` files; structured data (budget, activity log, links index) in a local SQLite database.
   - *Exception — Mac Calendar and Reminders:* events and reminders the owner creates or edits in big-app are written to the Mac's Calendar/Reminders stores via EventKit; macOS may sync them to the accounts the owner set up (iCloud, Google). big-app itself sends nothing; only a task line the owner explicitly sends leaves a note. Exception: a note the owner explicitly shares through the macOS Share menu (AirDrop, Messages, Mail and so on) is handed to macOS as text; big-app makes no network call, macOS and the app the owner picks do the sending.
2. **Personal data never leaves; public data may flow in.** Only the browser pane, the markets module, and the Today page's weather and news may make network requests. Weather requests carry a typed city name or city-level coordinates; news requests carry only fixed feed addresses. Markets requests carry public inputs only (tickers, headlines, price data) — never budget, purchases, holdings, notes, or journal.
3. **Network access is enforced by the app, not by convention.** All outbound network calls from app code go through the Rust backend; the app's UI webviews cannot make arbitrary requests (enforced via Tauri's capability/permission config and CSP). The owner can verify with an external firewall monitor (e.g. Little Snitch).
   - *Exception — browser pane:* page loads happen directly in the browser pane's own webview (not proxied through Rust). That webview gets its own capability set with **no** IPC access to data commands (notes, journal, budget, activity log). Capabilities must be scoped per webview from step 1.
   - *Exception — model downloads:* one-time downloads of on-device models (Whisper, Ollama), started explicitly by the owner, are allowed.
   - *Exception — app updates:* the owner-started update check and download (Rust only, this repo's GitHub Releases only, app version and platform only) is allowed.
4. **Sensitive data is AI-local.** Any AI that reads the journal, notes, or activity log must run on-device (e.g. a local model via Ollama). Cloud AI (e.g. Grok) is only allowed for public market data.
5. **Secrets** (API keys) are stored in the macOS Keychain, never in the repo, config files, or logs.
6. **The terminal is the owner's responsibility.** It is a normal shell; whatever the owner runs there (opencode, git, curl, cloud AI tools) is outside the app's network rules. The app's part: the data folder lives in a dedicated location separate from code projects, and new terminals never open in the data folder by default, so AI coding tools don't pick up notes or journal by accident.

## 7. Technology (decided)

- **App shell:** **Tauri 2** — Rust backend, system WebKit webview. Chosen over Electron for lower RAM and a Rust backend to guard data; chosen over all-Rust UI to keep React.
- **Frontend:** **TypeScript + React.**
- **Backend:** **Rust** — owns file I/O, the database, the terminal process, network calls, transcription, and enforcement of the privacy rules.
- **Dependency policy:** prefer widely used, actively maintained open source with small dependency trees; lockfiles committed; `cargo audit` and `npm audit` run in CI.

Candidate components (to be confirmed in each step's spec):

| Need | Candidate |
|---|---|
| Terminal rendering | xterm.js |
| Terminal process (PTY) | `portable-pty` (Rust) |
| Editor (code + Markdown) | CodeMirror 6 |
| Local database | SQLite (via `rusqlite` or `sqlx`) |
| Speech-to-text | Whisper via `whisper.cpp` / `whisper-rs`, on-device |
| Notifications | Tauri notification plugin (macOS native) |
| Browser pane | Tauri multi-webview (currently unstable — highest technical risk) |
| Local AI (future) | Ollama |
| Cloud AI for markets (future) | xAI Grok API with X search — to be researched |

## 7a. Who writes the code (decided)

**AI writes all the code; the owner is the planner and reviewer.**
- The owner sets direction, approves specs and plans, and reviews changes. AI (the assistant or opencode) does the implementation.
- Plans are larger tasks, each backed by tests that prove it works.
- **Privacy-critical code** (data-folder file I/O, the SQLite layer, network gating / capability config) gets extra scrutiny: kept small and isolated, each change explained in plain language in its PR, and covered by tests that check the privacy rules in §6 (e.g. a test that the UI webview cannot reach the network, a test that blocked sites never appear in the activity log).

## 8. Modules

### 8.1 Shell
Main window, splittable/rearrangeable panes, command palette, the local data folder, quick-capture hotkey, and the shared **linking + search foundation** every later module plugs into (a common way to reference "a thing" — note, file, page, purchase, stock — so any module can link to and be linked from notes).

### 8.2 Terminal
Real shell in a pane; runs opencode and normal CLI tools.

### 8.3 Editor & notes (second-brain core)
One editor for code files and Markdown notes. Obsidian-style `[[wikilinks]]`, backlinks, full-text search. Notes are plain `.md` files in a folder, readable by any other tool. A **daily page** per day.

### 8.4 Journal (voice-first)
- One key to start recording, speak, stop → transcribed on-device into a dated journal entry on the daily page.
- Audio deleted after transcription by default; option to keep it.
- Nudges: macOS notification at a user-chosen time ("Got 2 minutes? Tell me about your day."); clicking it starts recording immediately. Later: smarter timing (end of work session).
- Daily page shows the day's activity summary on top, journal entries below.

### 8.5 Budget (private)
Hand-logged purchases (amount, category, date, note); monthly budget per category; spent vs. remaining. Never touches the network.

### 8.6 Browser
Real web pages in a pane via the system webview; tabs, address bar, bookmarks, and a **private mode** that logs nothing. Save a page into notes.

### 8.7 Activity log (digital habits)
Records locally, automatically:
- Domains visited and time spent (domain only — never full URLs, page content, or typed input).
- Which projects/files were worked in and for how long.
- That a module was used (e.g. "updated budget") — never budget amounts or items.

Never records:
- Sites on the **block list** — ships with defaults (banks, brokerages, payment sites, health portals, password managers), user-editable. For blocked sites, not even the visit is recorded.
- Anything in private mode.
- Terminal command text.

Controls: pause, delete by day, edit block list. Budget figures appear on the daily page only if the owner explicitly enables it.

### 8.8 Markets (future spec)
Watchlist, prices, price history, news feed, X sentiment via Grok, and AI-generated stock pitches.
- Prices come from a market data provider (the source of truth), never from the AI.
- Every pitch cites its sources (posts, articles, price moves).
- Pitches are ideas, not trades.
- Before speccing: research current xAI API pricing/X search capability and free tiers of market data providers (Finnhub, Alpha Vantage, Polygon, etc.).

### 8.9 AI reflection (future spec)
Weekly/monthly reflection over journal and activity log using an on-device model only.

## 9. Build order

Each step: design conversation → spec → plan → build → in daily use before the next starts.

1. **Shell + terminal** — pane layout, data folder, command palette, linking/capture foundation; opencode runnable inside.
2. **Editor, notes, daily page.**
3. **Voice journaling + nudges.**
4. **Habits** — screen time on the Mac (the Mac part of the activity log) + owner-marked body habits, in the Journal workspace slot. (Owner decision 2026-11-08; spec `2026-11-08-habits-design.md`.)
5. **Budget + investing** — one module: hand-logged budget and the owner's stock holdings together (owner decision 2026-11-08; design conversation at this step; prices come over the network with public tickers only, amounts and holdings stay local).
6. **Browser pane** (+ private mode).
7. **Activity log, rest** — the browser pane reports into the step 4 log.
8. **Future:** markets & AI pitches; then AI reflection. Also later: AI reminders and voice commands from the journal (local model).

Rationale: usable from step 1, terminal first so the owner can work inside the app, riskiest pieces (browser) later once the codebase is familiar.

## 10. Open questions (resolved in later specs)

- Shape of the linking/reference model and capture flow (step 1 spec), including whether quick capture is system-wide (works with the app in the background) or in-app only.
- Whether to import or interoperate with the owner's existing Obsidian vault (would inspect templates only, with permission).
- Exact data folder location and backup approach.
- Browser pane feasibility in Tauri multi-webview; fallback if it stays unstable.
- Market data provider and AI provider choice (research pending).

## 11. Calls made by the assistant (owner to confirm)

- macOS as the only target platform.
- SQLite for structured data; plain Markdown for notes/journal.
- API keys in macOS Keychain.
- Audio deleted after transcription by default.
- Activity log comes after the browser in the build order.
- Network enforcement via Tauri capabilities + CSP, with all app requests routed through Rust; browser pane webview and owner-initiated model downloads are scoped exceptions.
