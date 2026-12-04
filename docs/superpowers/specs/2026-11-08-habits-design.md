# Step 4 — Habits: Screen Time and Body Habits in One Calm View

**Date:** 2026-11-08
**Conforms to:** `2026-11-05-vision-design.md` (privacy invariants in §6 and `CLAUDE.md` apply throughout). Builds on step 1 (shell, settings), step 2 (daily page, index), step 3 (dictation). Mockups: `.superpowers/brainstorm/38761-1794031493/content/habits-simple-v3.html` (main list) and `habits-lines-v6.html` (trends) — v6 is the approved trends design.

**Place in the build order (owner decision 2026-11-08):** this is **step 4**. Budget moves to step 5; the browser pane and the rest of the activity log follow. Habits builds the Mac part of the vision's activity log (§8.7) early.

**Place in the app (owner decision 2026-11-08):** Habits takes the **Journal workspace slot (⌘4)**, which has been an empty placeholder since step 3 made the journal part of today's daily page. The app keeps five workspaces: Today, Code, Notes, Habits, Finance.

## 1. Intent

The owner wants to be more intentional with their time and finds it hard to see their habits: "what my bad habits are, what my good habits are, and in what direction I should be improving." Doom-scrolling, sitting too much, and skipping exercise are the pain; time on X is acceptable within a limit because it gives stock, tech, and news information, while Instagram gives little.

big-app's aim is to centralise the owner's life so nothing else needs opening. Habits brings **digital habits (screen time, measured automatically)** and **physical habits (marked by the owner)** into one view that a person understands at a glance: "these are my habits, this is what I did, this one needs work." Some people (the owner included) also want trends; those sit one scroll below, never in the way.

Done when the owner opens Habits and, within a few seconds, knows what went well and what to work on this week, and can scroll down to see whether each habit is trending the right way over 12 weeks, 6 months, or a year.

## 2. Goals, non-goals, anti-goals

**Goals**
1. **Screen time on this Mac**, measured automatically: time per app and, for Safari and Chrome, per **domain** of the active tab.
2. **Owner-marked habits** with a rhythm (daily or weekly), marked in one click.
3. **Main view**: one sentence that says what to work on, then one line per habit — days done as dots, "N of 7", red only for what needs work. Period switch: Today / Week / Month / Year.
4. **Trends** below the main view: one thin line graph per habit, a one-sentence meaning, a dashed average with its number, hover for exact values. Period switch: 12 weeks / 6 months / Year.
5. **Streaks and missed marks** for habits (owner wants them here).

**Non-goals (later)** — owner decisions 2026-11-07/08 unless marked
- iPhone screen time or any phone sync. Mac only for now.
- Long-term goals that are not yet habits ("build more with my Raspberry Pi").
- Measuring time inside big-app's own browser pane (step 5 does not exist yet). *(Assistant's call: the browser pane, when built, reports into the same log.)*
- AI insight over habits — later, on-device only (vision §8.9).
- Notifications or reminders for habits. *(Assistant's call: the only nudge stays the journal nudge.)*
- **Deep focus** as a habit. It is subjective; start with what can be measured (Coding time) and add it once the owner knows what a deep-focus session looks like. (Owner decision 2026-11-08.)

**Anti-goals (failure even if it works)**
- **Overwhelming the eye.** The owner rejected a dense grid and bulky charts. The main view must read like a short list; charts only in Trends; no emoji; no colour except blue (on track) and red (needs work).
- Recording full URLs, page titles, page content, typed text, window titles, terminal commands, or anything in private windows (vision §8.7).
- Recording a site on the block list at all — not even that it was visited.
- Any habit or screen-time data leaving the machine.
- Streaks or red marks leaking into notes or the journal: those stay duty-free (step 2 anti-goal). Red/streaks live **only** in Habits.

## 3. Habits

Two kinds, one list.

**Measured habits** (screen time). Each is a rule over the screen-time log:
- *Target:* an app (e.g. "Visual Studio Code") or a domain (e.g. `instagram.com`), or a small group of them (e.g. "Coding" = editor + terminal apps + big-app's Code workspace).
- *Direction:* **less** (any time counts against you; e.g. Instagram), **limit** (fine up to N min a day; e.g. X ≤ 30), or **more** (time counts for you; e.g. Coding).
- *Needs work* when: less → this period's daily average is above last period's; limit → over the limit on more than one day this week (or the period's average is over the limit for Month/Year); more → below last period's average.

**Marked habits** (body and care). Owner-defined name, optional one-line description, rhythm **daily** or **weekly**, goal (days per week for daily habits, default 7; once per week for weekly).
- Starting set (owner's list): Active (walk, run, gym, basketball, pickleball, tennis), Stretching (hips and mobility), Skincare, Eye heat pad (weekly).
- *Mark* = click the habit's dot for today (click again to undo). Past days can be marked by clicking their dot (owner forgot to mark).
- *Needs work* when the period's count is below the goal pace.
- *Streak:* consecutive periods (days for daily, weeks for weekly) that met the habit — shown in the habit's hover/trend sentence, not as a badge. A daily habit's streak counts days marked; it does not break on today until today is over.

Habits are added, edited, archived (not deleted, so history stays) from the Habits view and from the palette ("New habit…").

## 4. Main view (mockup v3)

Top to bottom:
1. Title **Habits** and the period switch **Today / Week / Month / Year**.
2. **One sentence**: "This week, work on **Active** and **Instagram**. Stretching is going well." Built from the needs-work rules (§3): up to two "work on" names (worst first), up to one "going well" name. If nothing needs work: "Everything is on track this week."
3. **Body and care** card: one row per marked habit — name, dots (one per day in Week; per week in Month; per month in Year; a single dot in Today), and "N of M". The value turns red only when the habit needs work. Weekly habits show "Done" / "Not yet".
4. **Screen time on this Mac** card: one row per measured habit — name (with "· limit 30 min a day" when it has one), a thin bar (share of limit, or relative to last period for less/more), and the total for the period. Red only when it needs work.

Clicking a marked habit's dot marks/unmarks that day. Clicking a row name opens edit.

## 5. Trends (mockup v6)

Below the main view, a **Trends** section:
- Period switch **12 weeks / 6 months / Year**. One point per week (12 weeks, 6 months) or per month (Year).
- One row per habit: name, **one sentence** ("Up. 5.9 days a week lately, from 4.2." / "Under your limit: 26 min a day."), and a **thin line graph** on the right:
  - 2 px line; **blue** when the habit is going the way the owner wants, **red** when it is going the wrong way;
  - a **dashed line at the period's average**, labelled with its number ("avg 5.4") — it recomputes with the period;
  - only the latest point is drawn as a dot at rest;
  - **hover**: a thin vertical guide, one dot, and a label with the exact value and its week/month ("6 days · week of Oct 26"). No other dots are ever drawn.
- "Lately" = the last third of the period vs the first two thirds. *(Assistant's call.)*

Look: the app's dark theme tokens and the Apple design rules used in the mockups — one accent blue, red only for needs-work, no shadows, no gradients, 18 px cards with hairline borders, weights 400/600, tight tracking on the 28 px title, SF system font.

## 6. Screen-time measurement

- Every few seconds (builder picks, ~5 s), record the **frontmost app** (bundle id + name). If it is Safari or Google Chrome, also record the **registrable domain** of the active tab (e.g. `x.com`, never the path or query).
- **Idle stops the clock:** no keyboard/mouse input for 2 minutes, screen locked, or display asleep → time is not counted.
- **Never recorded:** private/incognito windows; domains on the block list (ships with defaults: banks, brokerages, payment sites, health portals, password managers — vision §8.7; owner-editable); window titles; URLs beyond the domain.
- Browser domain needs one-time macOS **Automation** permission for Safari and Chrome. If refused, the app still records the browser as an app, and Habits shows a one-line note on how to allow it.
- **Controls** (palette): Pause screen time (until resumed), Delete screen time for a day, Edit block list.

## 7. Data and privacy

Privacy-critical modules (per `CLAUDE.md`): the screen-time recorder, the habits database layer, and capability changes.

- One new SQLite file, **`~/big-app-data/habits.sqlite`**, holding habit definitions, marks, and the screen-time log (app, domain, start, seconds). Not derived data — it is not rebuildable, so it is separate from `index.sqlite`. *(Assistant's call.)* Writes go through one small Rust module.
- No network. No new network crates. All new commands granted to the main window only.
- Block-list check happens **before** a record is written; a blocked domain never reaches the database.
- Terminal start-dir rule unchanged (data folder never a default cwd).

**Tests that must exist** (each fails if its invariant breaks):
1. A blocked domain produces no row at all (not even with zero time).
2. A private-window sample produces no row.
3. Only the registrable domain is stored (input `https://www.x.com/home?x=1` → `x.com`); no path, query, or title is ever passed to the database layer.
4. Idle samples add no time.
5. Needs-work rules (§3) for each direction, and the "work on" sentence picks worst-first, at most two.
6. Streak counting: daily and weekly, including "today not over yet".
7. Averages and "lately vs before" sentences for each period.
8. Existing privacy tests (HTTP crate rule, capabilities, CSP) still pass, updated only by the new main-window grants.

## 8. Acceptance criteria

- [ ] After one day of normal use, Habits shows time for the apps used and for `instagram.com` / `x.com` visited in Safari or Chrome.
- [ ] A site on the block list and a private window leave no trace in `habits.sqlite`.
- [ ] Walking away for 5 minutes adds no screen time.
- [ ] Marking Stretching today takes one click and updates "N of 7" and the trend at once.
- [ ] The top sentence names what needs work; with everything on track it says so.
- [ ] Trends: lines, dashed average with number, hover shows the exact value; switching period changes the average.
- [ ] No streaks or red marks appear in notes, journal, or the daily page.
- [ ] §7 tests pass; audits clean or exceptions explained; no outbound connections.

## 9. Left to the builder

- How the frontmost app and active-tab domain are read (e.g. NSWorkspace + AppleScript/ScriptingBridge from Rust), and the sampling interval. Justify any new crate.
- Registrable-domain logic (a small public-suffix approach is fine; justify any crate).
- Exact sentence wording beyond the examples, within the plain-language tone above.
- Schema details, retention of raw samples (may roll up to daily totals per app/domain).
- Commit sizing: each commit touches fewer than 5 files and type-checks alone (owner rule).

## 10. Calls made by the assistant (owner to confirm)

- Streaks shown in Trends sentences and hover, not as badges on the main list.
- "Lately" = last third of the period vs the rest.
- Separate `habits.sqlite`, not inside `index.sqlite`.
- Big-app's own browser pane (later) reports into the same log; no work for it now.
- No habit reminders/notifications.
- A missed past day can be marked afterwards.
- Starting measured habits: Instagram (less), X (limit 30 min a day), Coding (more) = time in Visual Studio Code, Terminal, iTerm, and big-app's Code workspace (big-app reports which of its workspaces is in front; time in big-app's other workspaces counts as "big-app").
- This is the Mac part of the vision's activity log (§8.7, step 6), moved earlier; its rules apply unchanged.
