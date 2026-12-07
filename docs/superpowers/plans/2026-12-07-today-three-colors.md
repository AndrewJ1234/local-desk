# Today page three colors (Pink) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** In the Pink theme, make the Today page read as white 60 / pink 30 / teal 10 (mockup variant A).

**Architecture:** All changes live in rules scoped to `:root[data-theme="pink"] .today` in `src/theme/pink.css`, either token overrides or a few element rules. `styles.css` is untouched, so the Dark theme and the rest of Pink can't change.

**Tech Stack:** CSS custom properties, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-07-today-three-colors-design.md` · mockup `.superpowers/brainstorm/7200-1796658714/content/today-colors.html` (variant A)

## Global Constraints
- Branch `feat/today-three-colors` off `dev`; PR to `dev`.
- Only `src/theme/pink.css` and the new test change. No edits to `src/styles.css`, so Dark is untouched.
- Colors (verbatim from the spec/mockup): primary `#ffffff`, secondary `#fdeef3`, accent `#1f9e8f`, accent soft `rgba(31, 158, 143, 0.14)`, text `#1d1d1f`, muted `#6e6e73`, faint `#8e8e93`, hairline `#f6d3df`, strong hairline `#efbfd0`.
- Raycast rules: 1px hairlines, no drop shadows. The focus ring is a border colour change only.

## Review Focus
- The status bar, pane tabs and Habits page in Pink must stay as they are, because every rule is scoped under `.today`.
- Hover on habit chips and rows must stay visible on white. `--hover` is derived from `--tint`, so `--tint` must become a neutral `0, 0, 0` inside `.today`.
- The hot-pink accent must not leak into Today. The Your-day "saved" flash animation uses `--accent`, so it turns teal, which is fine.
- Contrast: faint `#8e8e93` on white is 3.3:1, which is fine for labels/meta only (same role as today). Body text uses `#1d1d1f`.

---

### Task 1: Today-scoped three-color rules

**Files:**
- Modify: `src/theme/pink.css`, appended after the existing `:is(.habits, .today)` block
- Create: `src/theme/pink.test.ts`

**Interfaces:** none (CSS only).

- [ ] **Step 1: Write the failing test** `src/theme/pink.test.ts`. Read `pink.css` with `readFileSync(new URL("./pink.css", import.meta.url), "utf8")`, extract the block whose selector is exactly `:root[data-theme="pink"] .today {` up to its closing `}`, and assert:
  - `it("gives Today a teal accent")`: block contains `--accent: #1f9e8f;` and `--ok: #1f9e8f;`
  - `it("uses neutral text greys on Today")`: contains `--text: #1d1d1f;`, `--muted: #6e6e73;`, `--faint: #8e8e93;`, `--tint: 0, 0, 0;`
  - `it("keeps pink to surfaces and hairlines")`: contains `--raised: #fdeef3;`, `--border: #f6d3df;`, `--border-strong: #efbfd0;`
  - `it("leaves the global Pink accent hot pink")`: the top `:root[data-theme="pink"] {` block still contains `--accent: #fd4674;`
- [ ] **Step 2: Run it.** `npx vitest run src/theme/pink.test.ts` should fail with 3 tests (Today block missing). The 4th passes.
- [ ] **Step 3: Implement.** Append to `pink.css`:
  - The `:root[data-theme="pink"] .today { … }` token block with the values above, plus `--accent-soft: rgba(31, 158, 143, 0.14);`, `--accent-line: rgba(31, 158, 143, 0.6);`, `--selection: rgba(31, 158, 143, 0.22);`.
  - Element rules, each prefixed `:root[data-theme="pink"] .today`:
    - `.glance` gets `background: var(--raised)` (pink strip).
    - `.capture-field` gets `background: var(--bg); border-color: var(--border-strong)`, and on `:focus-within` `border-color: var(--accent)`.
    - `.habit-chip` gets `background: var(--raised)`. `.habit-chip.on` gets `background: var(--accent-soft); border-color: transparent`.
    - `.day-kind` (filled capture dot, not `.note`) gets `background: var(--accent)`.
    - `.today-tabs button[aria-pressed="true"]` gets `border-bottom-color: var(--accent)`.
- [ ] **Step 4: Run** `npx vitest run src/theme/` and then `npx tsc --noEmit`. Expected: all pass.
- [ ] **Step 5: Commit** `feat: three colors on the Pink Today page` (pink.css + pink.test.ts).

### Task 2: Screenshot evidence

**Files:** `.superpowers/render/shot13.mjs` (git-ignored, not committed)

- [ ] **Step 1:** Copy `.superpowers/render/shot12.mjs` to `shot13.mjs`. Set `localStorage.theme = "pink"` and the Today workspace. Add fakes so the accent shows: 4 habits with 2 marked today, 2 captures and 1 note today, a few `today_news` items, and 2 held stocks. Screenshot the `.today` element to `.superpowers/shots/today-three-colors.png`. Follow the HANDOFF render notes: Vite on :1430 via `scripts/render-vite.mjs`, never :1420, never `pkill vite`.
- [ ] **Step 2:** Open the PNG and compare it to mockup A. Check that pink appears only on the strip and chips, that teal is visible in 5+ places, and that the text is grey rather than mauve. Also render once with `theme = "dark"` and confirm Today looks unchanged versus `main`.
- [ ] **Step 3:** Attach both PNGs to the PR description as evidence.
