# Landing Page Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A static portfolio page in `site/` (layout A) with a 16s CSS-animated loop of the app using made-up data.

**Architecture:** Two static files (`site/index.html`, `site/style.css`), no JS framework, no build. The loop is CSS keyframes on one 16s cycle (4 scenes × 4s). A vitest file reads the HTML/CSS as text and pins the invariants (no third-party scripts, real shortcuts, reduced motion). Vercel serves `site/` as-is.

**Tech Stack:** HTML, CSS, vitest 5 (already installed; default include picks up `site/*.test.ts`).

**Spec:** `docs/superpowers/specs/2026-12-06-landing-page-design.md` · chosen mockup: `docs/superpowers/specs/2026-12-06-landing-page-mockup.html` (option A — copy its loop markup/CSS, drop the B/C variants and the `<template>` cloning)

## Global Constraints

- Made-up data only. Allowed demo content: city "Lisbon", note "Trip ideas", purchases Coffee $4.50 / Groceries $62.10 / Train ticket $38.00, budget "$412 of $900", project `~/demo-project`.
- No `<script src>`, no external fonts, no analytics, no requests to any other host. Inline `<script>` not needed — page is pure HTML/CSS.
- Colours/fonts copied from `src/styles.css` tokens (`--bg #0d0d0d`, `--sidebar #101111`, `--chrome #141516`, `--text #f5f5f7`, `--muted #a1a1a6`, `--faint #7c7c82`, `--link #5ca8ff`, hairline `rgba(255,255,255,.08)`; font `-apple-system, BlinkMacSystemFont, system-ui, sans-serif`, mono `ui-monospace, Menlo, monospace`). Raycast style: near-black page, 1px hairlines, white pill CTA.
- Dark only. No emoji, no boxed icon tiles, line graphs only.
- GitHub link: `https://github.com/AndrewJ1234/big-app`.

## Review Focus

- Reduced motion (`prefers-reduced-motion: reduce`): animations off, scene 1 (Code) visible, other scenes hidden — pinned by test `reduced motion shows first scene only`.
- Narrow screens (≤ 640px): app window fits width without horizontal scroll; feature rows stack — checked in Task 2 screenshot at 390px.
- Scene overlap: at any moment exactly one scene is visible (keyframe windows 0–25/25–50/50–75/75–100%) — checked in Task 2 screenshots at t≈2s, 6s, 10s, 14s.
- Wrong shortcuts on the page misrepresent the app — pinned by test `feature rows use the app's real shortcuts`.
- Third-party request sneaking in (font CDN, analytics) — pinned by test `no external resources`.

---

### Task 1: Page, styles and invariant tests

**Files:**
- Create: `site/index.html`, `site/style.css`
- Test: `site/page.test.ts`

**Interfaces:**
- Produces: `site/index.html` with elements `.win` (app window), `.scene.s1`…`.s4`, `.caption`, `.feat` rows; Task 2 screenshots these.

- [ ] **Step 1: Write the failing tests** in `site/page.test.ts` (read files with `readFileSync(new URL("./index.html", import.meta.url), "utf8")`; add `// @ts-expect-error no @types/node` above the `node:fs` import, matching `vite.config.ts`):

```ts
test("no external resources", () => {
  expect(html).not.toMatch(/<script\b[^>]*\bsrc=/i);
  expect(html + css).not.toMatch(/(src|href)=["']?https?:\/\/(?!github\.com\/AndrewJ1234\/big-app)/i);
  expect(css).not.toMatch(/@import|url\(\s*["']?https?:/i);
});
test("feature rows use the app's real shortcuts", () => {
  for (const k of ["⌘K", "⌘P", "⌃`", "⌘⇧N", "⌥Space"]) expect(html).toContain(k);
});
test("four scenes on one 16s loop", () => {
  for (const s of ["s1", "s2", "s3", "s4"]) expect(html).toContain(`scene ${s}`);
  expect(css).toMatch(/16s/);
});
test("reduced motion shows first scene only", () => {
  const block = css.slice(css.indexOf("prefers-reduced-motion"));
  expect(block).toMatch(/animation:\s*none/);
  expect(block).toMatch(/\.s1[^{]*\{[^}]*opacity:\s*1/);
});
```

- [ ] **Step 2: Run** `npx vitest run site/page.test.ts` — Expected: FAIL (files missing).

- [ ] **Step 3: Build `site/index.html` + `site/style.css`** from mockup option A. `<title>big-app — one window for code, notes and money</title>`, meta description + viewport. Sections in order: nav (`big-app` · Features · GitHub), hero (h1 "Your editor, terminal, notes and money. One window.", sub "A local-first macOS workspace. Nothing leaves your machine.", pill "View on GitHub" → repo, ghost "See how it works ↓" → `#demo`), `#demo` app window + caption + progress bar, `#features` rows:
  - Command palette — "Every action, one box" `⌘K`
  - Go to file — "Fuzzy-find any file in the project" `⌘P`
  - Editor + terminal — "Terminal under the file, like VS Code" `⌃\``
  - Quick capture — "Catch a thought from any app" `⌘⇧N`
  - Voice dictation — "On-device Whisper, nothing uploaded" `⌥Space`
  - Linked notes — "Link notes to files, pages, purchases" `[[`
  Then a one-line footer: "Built with Tauri 2, Rust and React. No accounts, no telemetry." Window height scales up from mockup (~300px body on desktop). `@media (max-width:640px)`: shrink type, stack feature row text under title, app window full width with `font-size` reduced. `@media (prefers-reduced-motion: reduce)`: `*{animation:none!important}`, `.s1{opacity:1}`, other scenes `opacity:0`, typed text full width.

- [ ] **Step 4: Run** `npx vitest run site/page.test.ts` — Expected: 4 passed. Then `npm test` — Expected: whole suite green.

- [ ] **Step 5: Commit** `git add site/ && git commit -m "feat: static landing page with animated app demo"`

### Task 2: Visual check and Vercel notes

**Files:**
- Create: `site/README.md`

**Interfaces:**
- Consumes: `site/index.html` from Task 1.

- [ ] **Step 1: Screenshot** `site/index.html` (file:// URL) in headless Chromium (Playwright from scratch dir; cached browser at `~/Library/Caches/ms-playwright/chromium_headless_shell-1228/chrome-headless-shell-mac-arm64/chrome-headless-shell`) at 1280×900 at t≈2s, 6s, 10s, 14s, and at 390×844 once; collect `pageerror`/console errors. Expected: 0 errors; each shot shows exactly one scene, correct tab highlighted; 390px shot has no horizontal scroll (`document.documentElement.scrollWidth <= 390`). Save PNGs to the scratch dir (not the repo) for the PR.

- [ ] **Step 2: Write `site/README.md`** (≤ 15 lines): what the page is, open `site/index.html` locally to preview, Vercel setup = New Project → import repo → Root Directory `site` → Framework Preset "Other", no build command; repo must be public for the GitHub button to work.

- [ ] **Step 3: Commit** `git add site/README.md && git commit -m "docs: how to preview and deploy the landing page"`
