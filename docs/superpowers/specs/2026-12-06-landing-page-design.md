# Landing page — design

**Date:** 2026-12-06 · **Size:** small · **Mockup:** `2026-12-06-landing-page-mockup.html` (option A)

## Why
Portfolio piece. Show what big-app is and how it works to people who will never install it. The app is complex, so a moving demo explains it faster than text.

## Goals
- One static page on Vercel: headline, "View on GitHub" button, a 16s looping demo of the app, a short feature list.
- Demo is an HTML/CSS copy of the app's look (real colours/fonts from `src/styles.css`), with **made-up data only**.
- Loads instantly, no build step.

## Non-goals (now)
- Downloads, installers, signing/notarization, auto-update. (Later, if it becomes a real product.)
- Per-feature animations, light mode, analytics.
- Making the repo public — separate step (secret/personal-content sweep + license), owner flips visibility.

## Anti-goals
- Any real note, journal, budget or holding on the page.
- Trackers or third-party scripts (the page is about a no-telemetry app).
- Looking "vibe-coded": must match Raycast DESIGN.md (near-black, hairlines, white pill CTA) and Apple type.

## Approaches
- **A — hand-built HTML/CSS + tiny script (picked).** No dependencies, one folder, easy to retime.
- B — real React components with faked Rust calls: heavy, breaks when the app changes.
- C — A plus GSAP: a dependency for what CSS keyframes already do.

## Decided
- Layout A (centered, Raycast-style): nav (`big-app` · Features · GitHub) → headline + subline → pill CTA + "See how it works ↓" → app window loop with caption + progress bar → feature rows with keycaps.
- Loop scenes, ~4s each: Code (editor + terminal running tests) → Notes (`[[link]]` highlights, backlinks pane appears) → Today (date, weather, headlines, week line graph) → Finance (spoken "coffee four fifty" → $4.50 row, spending-vs-budget line).
- Lives in `site/` in this repo (`index.html`, `style.css`). Vercel project root = `site/`, no framework.
- GitHub link points at the repo; it 404s for visitors until the repo is public.

## Left to the builder
- Final headline copy; feature rows must use the app's **real** shortcuts (check `src/` and `src-tauri/src/settings.rs`, e.g. dictation = `Alt+Space`).
- `prefers-reduced-motion`: show the loop's first scene, static.
- Narrow screens: app window scales down; feature rows stack.
- Check: page opens in headless Chromium with no console errors; screenshot of each scene in the PR.
- Vercel hookup is owner's (account login); builder documents the two settings needed.
