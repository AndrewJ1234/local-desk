# Step 7 — Activity Log, Rest

**Date:** 2026-11-19
**Conforms to:** `2026-11-05-vision-design.md` §8.7 (activity log) and §6 invariant 6 (domains + duration and project + duration only; skips block-listed sites, private mode, terminal command text, budget amounts).
**Builds on:** step 4 screen time (`2026-11-08-habits-design.md`), step 6 Browser (`2026-11-08-step6-browser-design.md`).

## 1. Intent
Screen time already records the front app and, for Safari and Chrome, the domain of the active tab. Time in big-app itself is recorded only as "big-app · Browser", "big-app · Code" and so on. Step 7 makes big-app report like any other app: the Browser reports the visible tab's **domain**, and the Code workspace reports the open **project**. Owner decision (2026-11-19): only these two items; module-use events and a Today activity summary are not built.

## 2. Goals
1. **Browser domains.** When big-app is in front and the Browser workspace is showing, a sample records `app = "big-app · Browser"` with the **registrable domain** of the tab that is on screen (the same `registrable_domain` rule as Chrome). The domain goes through the existing block-list check before any write.
2. **Private tabs record nothing.** When the tab on screen is a private tab, the sample is dropped completely — not even the app is recorded (same rule as Chrome incognito).
3. **Project time.** When big-app is in front and the Code workspace is showing, a sample records `app = "big-app · Code"` with the **project folder name** (the last path part of the open project folder, e.g. `big-app`; never the full path) in the row's detail column. With no project open, the detail is empty.
4. **Habits keep counting.** A measured habit matches a usage row when its targets contain the row's domain/detail **or** its app (today: domain if present, else app). So "Coding" (target `big-app · Code`) still counts Code time that now has a project, and site habits (e.g. `instagram.com`) count time in big-app's Browser.

## 3. Non-goals / anti-goals
- No page titles, paths, queries or full URLs; no full project paths; no file names; no terminal text.
- No new table, column or dependency. One small command, `browser_visible`, granted to the main window only. The `usage.domain` column now holds "a site's registrable domain, or the project folder name for big-app · Code rows"; its comments and the TS type say so.
- Module-use events ("updated budget") and a Today activity summary: not in this step.

## 4. How it works
- `browser/mod.rs` keeps the id of the **visible** tab (stored or private). It has one writer: the Browser view calls the command `browser_visible(id)` whenever the visible tab changes (and `null` on unmount); `browser_close` clears it for that id. `visible_tab(app) -> Option<(u32, Option<String>)>` returns the id even when the tab has no page view yet (URL `None`), so a blank private tab is known and records nothing. Known gap: right after switching from a stored tab to a private one, one 5 s sample can still go to the previous stored tab's domain; a private tab's domain is never recorded.
- `habits/sample.rs` gains a pure function that builds a big-app sample from the workspace name, the shown tab (with `is_private`) and the project folder; `to_record` returns `(app, detail)` where detail is the domain (browser) or the project name (Code). The recorder calls it when the front app is big-app.
- `src/habits/stats.ts` `matches` checks domain/detail **or** app.

## 5. Tests (privacy)
- A private shown tab → no record at all.
- A shown tab `https://www.instagram.com/p/1` → `("big-app · Browser", Some("instagram.com"))`; a blocked domain leaves no row (existing db test covers the write path).
- Project `/Users/x/coding_projects/big-app` → detail `big-app`; the stored detail never contains `/`.
- The habit `Coding` counts a `big-app · Code` row whose detail is `big-app`; the habit `Instagram` counts a `big-app · Browser` row with domain `instagram.com`.

## 6. Known gaps (accepted)
- **A habit that targets a browser app** (e.g. "Google Chrome") now counts all time in that browser, including rows with a site; before, it counted only rows without a site. This also changes past days. No default habit targets a browser app.
- A project folder named like an app or a site that is also a habit target (e.g. a folder called `instagram.com`) counts toward that habit; a folder whose name is a blocked domain is not recorded. The block list cannot hide a project with no dot in its name.
- If telling Rust about the visible tab ever failed, the previous tab's site could get the time until the next tab change (never a private tab's site).
