# Step 4 — Habits Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Habits workspace (⌘4) that shows screen time measured on this Mac and owner-marked body habits in one calm list, with thin line-graph trends below.

**Architecture:** Rust owns the privacy-critical parts: a recorder thread that samples the frontmost app (and the active tab's registrable domain in Safari/Chrome) every 5 s, filters private windows, blocked domains and idle time, and adds seconds to daily totals in `~/big-app-data/habits.sqlite`; plus CRUD for habits and marks. Rust returns raw rows; all view math (needs-work, sentences, streaks, trend buckets, averages) is pure TypeScript in `src/habits/stats.ts`, so it is easy to test. The UI follows the approved mockups v3 (main) and v6 (trends).

**Tech Stack:** Tauri 2, Rust (`rusqlite` already present; `objc2-app-kit` + `objc2-core-graphics` 0.3 already in the lock file, added as direct deps), `osascript` for browser tabs, React/TS, inline SVG, Vitest.

**Spec:** `docs/superpowers/specs/2026-11-08-habits-design.md` (mockups: `.superpowers/brainstorm/38761-1794031493/content/habits-simple-v3.html`, `habits-lines-v6.html`)

## Global Constraints

- Each commit touches **fewer than 5 files** (lock files count) and type-checks alone (`pnpm -s tsc --noEmit`, `cargo check`); all tests green at every commit. Branch `feat/step4-habits`. Commits end with the `Co-Authored-By` line.
- In this sandbox, Rust builds need `CMAKE=<scratchpad>/cmakevenv/bin/cmake` (whisper-rs); the owner's shell does not.
- Database: `paths::data_dir().join("habits.sqlite")`. Only `src-tauri/src/habits/db.rs` opens or writes it.
- Never stored: path, query, page title, window title, full URL, private/incognito windows, blocked domains (no row at all), idle time (≥ 120 s without input). Screen lock and display sleep are covered by the idle rule (no input) — no separate probe.
- Sample interval `5` s; idle threshold `120` s.
- Default block list (registrable domains): `chase.com, bankofamerica.com, wellsfargo.com, citi.com, capitalone.com, americanexpress.com, discover.com, usbank.com, schwab.com, fidelity.com, vanguard.com, robinhood.com, etrade.com, paypal.com, venmo.com, stripe.com, mychart.org, kaiserpermanente.org, 1password.com, bitwarden.com, lastpass.com, dashlane.com`.
- Seeded habits (first open only): marked — `Active` ("Walk, run, gym, sport", daily, goal 5), `Stretching` ("Hips and mobility", daily, goal 7), `Skincare` (daily, goal 7), `Eye heat pad` (weekly, goal 1); measured — `Instagram` (less, targets `instagram.com`), `X` (limit 30 min/day, targets `x.com, twitter.com`), `Coding` (more, targets `Visual Studio Code, Terminal, iTerm2, big-app · Code`).
- Weeks start Monday. Copy: top sentence "This week, work on **A** and **B**. **C** is going well." / "Everything is on track this week."; trend sentences "Up. 5.9 days a week lately, from 4.2." / "Down. …" / "Steady at about N days a week." / "Under your limit: N min a day." / "Over your limit: N min a day."
- Look: app theme tokens in `src/styles.css`; one accent `--accent`, red `--danger-text` only for needs-work; no shadows, no gradients, no emoji; cards 18 px radius with `--border` hairline; weights 400/600; title 28 px, letter-spacing −0.374 px.
- Info.plist gains `NSAppleEventsUsageDescription`: `big-app reads the website name of the front tab in Safari and Chrome to measure screen time. Only the site name is kept, on this Mac.`
- New commands granted to the `main` capability only. No network crates.

## Review Focus

1. **Safari private windows** cannot be told apart by AppleScript on some Safari versions → if not detectable, Safari is recorded as an app only (never a domain). (Task 3 spike + test on `browser_sample` parsing.)
2. **Automation permission refused** → osascript errors; the app records the browser as an app and the UI shows the one-line note. (Task 3 test: error output → `domain: None`, still counted.)
3. **Day boundary**: a sample at 23:59:58 with 5 s interval → seconds go to the day of the sample, not split; a new day starts new totals. (Task 2 test.)
4. **Archived habits** keep history but vanish from the lists; marking a future day is refused. (Task 1 test.)
5. **Empty data** (fresh install, no usage) → main view and trends render "No data yet" lines, no NaN averages. (Task 5 test.)

---

### Task 1: Habits database

**Files:** Create `src-tauri/src/habits/mod.rs` (`pub mod db;` + later modules), `src-tauri/src/habits/db.rs`; Modify `src-tauri/src/lib.rs` (`pub mod habits;`).

**Interfaces — Produces:**
- `pub struct HabitsDb { conn: rusqlite::Connection }`; `HabitsDb::open(path: &Path) -> Result<HabitsDb, String>` (creates schema + seeds on first open, `PRAGMA user_version = 1`).
- `#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)] pub struct Habit { id: i64, name: String, note: String, kind: Kind, rhythm: Rhythm, goal: u32, direction: Option<Direction>, limit_min: Option<u32>, targets: Vec<String>, archived: bool }` with lowercase serde enums `Kind {Marked, Measured}`, `Rhythm {Daily, Weekly}`, `Direction {Less, Limit, More}`.
- Methods: `habits(&self) -> Result<Vec<Habit>>` (not archived, sort order), `save(&self, h: &Habit) -> Result<i64>` (id 0 = insert), `archive(&self, id: i64)`, `mark(&self, id: i64, day: NaiveDate, on: bool, today: NaiveDate)` (error `"future day"` if `day > today`), `marks(&self, from: NaiveDate, to: NaiveDate) -> Result<Vec<(i64, String)>>`, `add_usage(&self, day: NaiveDate, app: &str, domain: Option<&str>, secs: u32)` (upsert into daily totals; **returns without writing if `domain` is blocked**), `usage(&self, from, to) -> Result<Vec<UsageRow>>` (`UsageRow { day: String, app: String, domain: String, seconds: u32 }`), `delete_usage_day(&self, day)`, `blocklist(&self) -> Result<Vec<String>>`, `set_blocklist(&self, domains: &[String])`.
- Schema: `habits(id, name, note, kind, rhythm, goal, direction, limit_min, targets TEXT /*JSON*/, sort, archived)`, `marks(habit, day TEXT, PRIMARY KEY(habit, day))`, `usage(day TEXT, app TEXT, domain TEXT NOT NULL DEFAULT '', seconds INTEGER, PRIMARY KEY(day, app, domain))`, `blocklist(domain TEXT PRIMARY KEY)` seeded from Global Constraints.

- [ ] **Step 1: Tests** (temp dir): fresh open seeds exactly the 7 habits in Global Constraints order; reopen does not seed again; `add_usage(day, "Safari", Some("chase.com"), 5)` → `usage` empty **and** `SELECT count(*) FROM usage` = 0; two adds for `x.com` same day → one row with 10 s; `mark` on tomorrow → `Err("future day")`; `archive` hides from `habits()` but `marks()` still returns its rows; `delete_usage_day` removes only that day; `set_blocklist` replaces the list.
- [ ] **Step 2:** `cargo test --lib habits::db` → FAIL. **Step 3:** implement. **Step 4:** PASS, clippy clean.
- [ ] **Step 5: Commit** `feat: habits database with block list and daily screen-time totals`.

### Task 2: Sample decisions (pure)

**Files:** Create `src-tauri/src/habits/sample.rs`; Modify `src-tauri/src/habits/mod.rs`.

**Interfaces — Produces:**
- `pub fn registrable_domain(url: &str) -> Option<String>` — http(s) only; lowercase host; strip `www.`; keep last two labels, or last three when the last two are in a small two-level suffix list (`co.uk, com.au, co.jp, co.nz, com.br, co.in`). `// ponytail: tiny suffix list, use a PSL crate if odd domains show up.`
- `pub struct Sample { pub app: String, pub browser: Option<BrowserTab> }`, `pub struct BrowserTab { pub url: Option<String>, pub private: bool }`.
- `pub fn to_record(s: &Sample, idle_s: u64) -> Option<(String, Option<String>)>` — `None` when `idle_s >= 120`; for a private tab → `None` (nothing recorded, not even the app); otherwise `(app, registrable_domain(url))`.

- [ ] **Step 1: Tests:** `registrable_domain("https://www.x.com/home?x=1") == Some("x.com")`; `"https://m.instagram.com/p/1"` → `instagram.com`; `"https://news.bbc.co.uk/a"` → `bbc.co.uk`; `"file:///a"`, `"about:blank"`, `""` → `None`; `to_record` with idle 120 → `None`, idle 119 → `Some`; private tab → `None`; tab with `url: None` (permission refused) → `Some(("Safari", None))`.
- [ ] **Step 2:** FAIL → **Step 3:** implement → **Step 4:** PASS.
- [ ] **Step 5: Commit** `feat: decide what a screen-time sample may record`.

### Task 3: macOS probes and the recorder thread

**Files:** Create `src-tauri/src/habits/probe.rs`, `src-tauri/src/habits/recorder.rs`; Modify `src-tauri/Cargo.toml`, `Cargo.lock` (first commit: deps + probe.rs + mod.rs); then `recorder.rs`, `lib.rs`, `src-tauri/Info.plist`, `src-tauri/src/settings.rs`.

**Interfaces — Produces:**
- `probe.rs`: `pub fn frontmost_app() -> Option<(String /*bundle id*/, String /*name*/, i32 /*pid*/)>` via `NSWorkspace::sharedWorkspace().frontmostApplication()`; `pub fn idle_seconds() -> u64` via `CGEventSourceSecondsSinceLastEventType(CombinedSessionState, AnyInput)`; `pub fn browser_tab(bundle_id: &str) -> Option<BrowserTab>` — `com.apple.Safari` / `com.google.Chrome` only, runs `osascript` with a fixed script (no string interpolation of untrusted data); Chrome reads `URL of active tab of front window` and `mode of front window` (`"incognito"` → private). Parsing split into `pub fn parse_osascript(stdout: &str, status_ok: bool) -> BrowserTab` (testable).
- **Safari private spike (Step 0):** try `tell application "Safari" to get URL of current tab of front window` in a private window. If Safari exposes no reliable private flag, `browser_tab` for Safari returns `BrowserTab { url: None, private: false }` always (app-only time) — **record the outcome as a Ruling**.
- `recorder.rs`: `pub fn start(app: AppHandle)` — thread, every 5 s: skip when `settings.screen_time_paused`; `to_record(...)`; if the frontmost pid is our own process, app name = `"big-app · " + current workspace label` (from `ScreenState.workspace`, set by Task 4's command); `db.add_usage(today, ...)` for 5 s.
- `settings.rs`: `screen_time_paused: bool = false`.
- `Info.plist`: add `NSAppleEventsUsageDescription` (exact text in Global Constraints).

- [ ] **Step 0:** spike (above), ledger the result.
- [ ] **Step 1: Tests:** `parse_osascript("https://x.com/a, normal\n", true)` → url `x.com…`, private false; `"…, incognito"` → private true; `("", false)` → `{url: None, private: false}`; settings default `screen_time_paused == false`.
- [ ] **Step 2:** FAIL → **Step 3:** add `objc2-app-kit = { version = "0.3", features = ["NSWorkspace", "NSRunningApplication"] }`, `objc2-core-graphics = { version = "0.3", features = ["CGEventSource", "CGEventTypes"] }` (already in the tree via Tauri; justify), implement. **Step 4:** PASS; clippy clean.
- [ ] **Step 5: Commits** `feat: read the front app, idle time and browser tab`, `feat: record screen time every 5 seconds`.

### Task 4: Commands, capability, API

**Files:** Modify `src-tauri/src/habits/mod.rs` (commands + `HabitsState(Mutex<HabitsDb>)`, `ScreenState { workspace: Mutex<String> }`), `src-tauri/src/lib.rs`, `src-tauri/build.rs`; second commit `src-tauri/capabilities/main.json`, `src-tauri/tests/privacy_config.rs`, `src/lib/api.ts`.

**Interfaces — Produces:** commands `habits_list() -> Vec<Habit>`, `habit_save(habit: Habit) -> i64`, `habit_archive(id: i64)`, `habit_mark(id: i64, day: String, on: bool)`, `habits_data(from: String, to: String) -> { marks: Vec<(i64,String)>, usage: Vec<UsageRow> }`, `screen_pause(on: bool)`, `screen_delete_day(day: String)`, `blocklist_get() -> Vec<String>`, `blocklist_set(domains: Vec<String>)`, `screen_workspace(label: String)`. Days are `YYYY-MM-DD`; reject others. TS mirrors in `api.ts` (`Habit`, `UsageRow`, `HabitsData` types; camelCase function names).

- [ ] **Step 1: Test:** `parse_day("2026-11-08")` ok; `"11/08/2026"`, `""` → error. Privacy test `MAIN_PERMS` gains the 10 grants (with a comment); the capture window list unchanged.
- [ ] **Step 2:** FAIL → **Step 3:** implement; `HabitsDb::open` in `setup` (failure → log, Habits shows an error line; app still runs). **Step 4:** `cargo test`, `tsc` PASS.
- [ ] **Step 5: Commits** `feat: habits commands`, `feat: habits commands for the main window`.

### Task 5: View math (pure TS)

**Files:** Create `src/habits/stats.ts`, `src/habits/stats.test.ts`.

**Interfaces — Produces:**
- `type Period = "today" | "week" | "month" | "year"`, `type TrendRange = "12w" | "6m" | "year"`.
- `periodDays(p: Period, today: Date): string[]` (Monday-start week).
- `markedRow(h: Habit, marks: Set<string> /*"id:day"*/, p: Period, today: Date): { dots: boolean[]; done: number; target: number; needsWork: boolean }` — Week: 7 dots by day; Month: dot per week (filled when that week met `goal`); Year: dot per month (met `goal` × weeks); Today: one dot. `target` = goal scaled to the period; `needsWork` when `done < target × elapsed fraction` (rounded down). Weekly rhythm: Week → `done 0|1`, label "Done"/"Not yet".
- `measuredRow(h: Habit, usage: UsageRow[], p, today): { minutes: number; perDay: number; share: number; needsWork: boolean; prevPerDay: number }` per spec §3 rules.
- `topSentence(rows: {name: string; needsWork: boolean; score: number}[]): { work: string[]; well: string | null }` — up to two worst (`score` = how far off, larger worse), one best on-track.
- `trend(h, marks, usage, range, today): { points: { label: string; value: number }[]; avg: number | null; lately: number | null; before: number | null; good: boolean; sentence: string }` — buckets: 12w = 12 weeks, 6m = 26 weeks, year = 12 months; marked value = days done per week (or per month); measured = avg min/day. "Lately" = last third vs first two thirds. `good` per direction (marked/more: lately ≥ before; less: lately ≤ before; limit: lately ≤ limit).
- `streak(h, marks, today): number` — daily: consecutive marked days ending today, or yesterday if today unmarked; weekly: consecutive weeks likewise.

- [ ] **Step 1: Tests** (fixed `today = 2026-11-08`, a Sunday): Active goal 5 with marks Mon/Wed/Sun → Week `done 3, target 5, needsWork true`; Stretching 6 of 7 → not needs work; Eye heat pad marked Thu → "Done"; Instagram this week 300 min vs last week 260 → needsWork; X 2 days over 30 → needsWork, 1 day over → not; `topSentence` picks two worst + one well; all on track → `work: []`; streak: marks Fri, Sat, not Sun → 2; weekly streak across 4 weeks → 4; trend for `[3,4,4,5,4,5,6,5,6,6,7,6]` → avg 5.1 (1 dp), lately 6.25 vs before 4.5, good, sentence "Up. 6.3 days a week lately, from 4.5."; **empty data → avg null, sentence "No data yet."** (Review Focus 5).
- [ ] **Step 2:** `pnpm vitest run src/habits` → FAIL. **Step 3:** implement. **Step 4:** PASS.
- [ ] **Step 5: Commit** `feat: habit view math — needs work, streaks, trends`.

### Task 6: Habits workspace — main view and trends

**Files:** Create `src/habits/HabitsView.tsx`, `src/habits/LineGraph.tsx`; Modify `src/workspaces.ts` (`"journal"` → `"habits"`, label "Habits", key "4"), `src/shell/Shell.tsx` (render `<HabitsView/>` for `habits`; report workspace label via `api.screenWorkspace` on switch); second commit `src/styles.css`, `src/shell/Placeholder.tsx` (drop `journal`), `src/palette/commands.ts` (switch-workspace label list), `src/today/Today.tsx` (LATER: Budget + investing "Step 5"; remove "Where your time went").

**Interfaces — Consumes:** Task 4 API, Task 5 functions.

- [ ] **Step 1:** `LineGraph({ points, avg, color, unit, width=200, height=44 })`: 2 px path, dashed avg line + `avg N` label to the right, last-point dot at rest, hover → vertical guide + single dot + tooltip `"{value} {unit} · {label}"`; no other dots. Matches mockup v6.
- [ ] **Step 2:** `HabitsView`: title + Today/Week/Month/Year switch; top sentence; "Body and care" card (dots clickable → `habitMark`, refetch); "Screen time on this Mac" card (bar + total; "· limit 30 min a day"); if no domain ever recorded for Safari/Chrome, one-line note "To see sites, allow big-app in System Settings → Privacy & Security → Automation."; then **Trends** (12 weeks / 6 months / Year, one row per habit: name, sentence, `LineGraph`, blue `--accent` if `good` else `--danger-text`). Refetch on mount, on period change, and every 60 s while visible.
- [ ] **Step 3:** saved `activeWorkspace = "journal"` falls back to Today (existing `isWorkspaceId` guard) — add a test in `layoutStore.test.ts` that `"journal"` loads as `"today"`.
- [ ] **Step 4:** `tsc`, `pnpm test` PASS.
- [ ] **Step 5: Commits** `feat: habits workspace with calm list and line-graph trends`, `chore: habits replaces the journal placeholder`.
- [ ] **Step 6: Hand check (owner)** — spec §8 rows on main view and trends.

### Task 7: Editing habits and screen-time controls

**Files:** Create `src/habits/HabitEdit.tsx`; Modify `src/habits/HabitsView.tsx` (open editor on row name / "New habit" button), `src/palette/commands.ts`.

- [ ] **Step 1:** `HabitEdit` sheet: name, note, kind (Marked / Screen time); marked → rhythm daily/weekly, goal (1–7 days or once a week); measured → direction less/limit/more, limit minutes (limit only), targets (comma list of app names or sites; sites normalised with `registrable_domain` rules client-side: strip scheme/`www.`). Save → `habitSave`; Archive button → `habitArchive`.
- [ ] **Step 2:** Palette: "New habit…" (opens Habits + editor), "Pause screen time" / "Resume screen time", "Delete screen time for a day…" (input `YYYY-MM-DD`), "Edit screen-time block list…" (input: comma list, prefilled).
- [ ] **Step 3:** `tsc`, `pnpm test` PASS. **Commits** `feat: add and edit habits`, `feat: screen-time controls in the palette`.

### Task 8: Finish

- [ ] **Step 1:** Full checks: `cargo test`, `cargo clippy --all-targets -- -D warnings`, `pnpm test`, `pnpm -s tsc --noEmit`, `pnpm build`, `cargo audit`, `pnpm audit`; outputs to the ledger.
- [ ] **Step 2:** Owner hand checks — spec §8 (one day of use, block list + private window leave no trace in `habits.sqlite` (`sqlite3 ~/big-app-data/habits.sqlite 'select * from usage'`), idle 5 min adds nothing, one-click mark, sentences, trends hover).
- [ ] **Step 3:** Ask the owner before pushing / opening the PR (base: `dev` after PR #5 merges, else stacked on `feat/step3-dictation`).
