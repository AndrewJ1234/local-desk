# v0.2 Phase 2: Themes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 18 built-in themes picked from a card grid in Settings, plus a "Scene art" toggle, plus Customize (8 colors) and Reset. All of it is driven by one table of 8 base colors per theme.

**Architecture:**
- `src/theme/themes.ts` holds the table.
- `src/theme/derive.ts` maps 8 base colors to every color token in `src/styles.css`.
- `src/theme/theme.ts` applies them as inline custom properties on `<html>`.
- Dark and Pink, when not customized, apply **no** inline tokens. Their hand-tuned CSS (`styles.css`, `pink.css`) stays exactly as it is today.
- Terminal and graph already re-read colors on `theme-changed`.

**Tech Stack:** React 19 / TypeScript, vitest (node env, pure logic), Vite asset imports for the SVGs. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-06-v02-settings-themes-onboarding-design.md`. Read §Goals 2, §Anti-goals, §Approaches/Themes, §Decided/Theme section, §Privacy and §Attribution. Mockup: `docs/superpowers/specs/2026-12-06-v02-themes-mockup.html`, variant **B: Card grid** (lines 78-85 and the `gridB` / `custB` render code).

## Owner decision needed (my ruling until you say otherwise)

**Pink in the spec table is a dark theme (`#1a1016` bg), but today's Pink (`pink.css`) is light:** white panes, pink chrome. The spec also says "Pink must look exactly as today". **Ruling:** today's look wins. Pink's 8 base colors come from `pink.css`, and only its card preview and Customize prefill use them: `#ffffff, #fecad9, #fbeaf0, #3b3b3b, #6b4f59, #fd4674, #a31515, #0000ff`. Options:
- **A:** use these colors. Recommended.
- **B:** add the spec's dark pink as an extra 19th theme, "Pink Night".

## Global Constraints

- Exactly 18 themes, with the names and 8 hex values from the spec table, in table order. Pink is the exception, per the ruling above.
- Ids are kebab-case names: `dark`, `light`, `pink`, `neon-night`, `harbor-lights`, `sunny-room`, `ember`, `deep-sea`, `paper`, `dracula`, `nord`, `tokyo-night`, `catppuccin-mocha`, `catppuccin-latte`, `github-dark`, `one-dark`, `solarized-light`, `gruvbox-dark`.
- Dark and Pink must look exactly as today when not customized: no inline tokens, and `data-theme` stays `dark` / `pink`.
- localStorage keys:
  - `theme`: the id. Unknown values fall back to `dark`.
  - `theme-custom`: JSON `{ "base": id, "colors": Base8 }`.
  - `theme-scene`: `"on"`, or absent.
  These are UI preferences, not personal data.
- No network, no new capabilities or CSP changes, no new dependencies. The SVGs are bundled. The CSP already allows `img-src 'self' data:`.
- Scene art shows only in the new-tab pane, bottom-aligned, under its content, and only when the toggle is on **and** a pixel theme is active (`neon-night`, `harbor-lights`, `sunny-room`). It is off by default.
- A customized theme is labeled `"<Name> (custom)"`. Picking any theme clears the customization.
- Palette: one `Theme: <Name>` command per theme, with id `theme-<id>`. These replace today's two.
- UI: calm and compact. The selected card has a neutral grey ring (`var(--border-strong)`, 2px), no blue. No emoji, no boxed icon tiles. CSS tokens only. Follow `.superpowers/design/` (Raycast DESIGN.md).
- Commits: conventional, fewer than 5 files each, and each one type-checks alone (`pnpm exec tsc --noEmit`).
- Attribution: `THIRD_PARTY_NOTICES.md` gets one entry per borrowed palette (license + source URL).

## Review Focus

1. **Stale or corrupt localStorage.** Possible values include `theme = "neon"` left over from older tests, `theme-custom` holding bad JSON, the wrong shape, or a `base` that is not the current theme. Expected: Dark, or the plain theme, and no crash. This is tested in Task 2.
2. **Switching from a derived theme back to Dark or Pink.** The inline tokens must all be removed, or Dark is left looking half-Nord. Tested in Task 2.
3. **Other windows (capture) follow every key.** A storage event for `theme-custom` or `theme-scene` must re-apply, not only one for `theme`. Tested in Task 2.
4. **Light themes in the terminal.** They need light ANSI colors (Pink's set), not Dark's. Tested in Task 3.
5. **Scene toggle on with a non-pixel theme.** Nothing should show. Tested in Task 4.

---

### Task 1: Theme table, token derivation, notices

**Files:**
- Create: `src/theme/themes.ts`, `src/theme/derive.ts`, `src/theme/derive.test.ts`
- Create: `THIRD_PARTY_NOTICES.md`

**Interfaces:**
- Produces:
  - `type Base8 = { bg; side; raised; text; muted; accent; string; keyword: string }` (all `#rrggbb`).
  - `type ThemeId = (typeof THEMES)[number]["id"]`, and `THEMES: readonly { id; name; base: Base8 }[]` (`as const`).
  - `PIXEL_THEMES: ThemeId[]`.
  - `findTheme(id: string): Theme | undefined`.
  - In `derive.ts`:
    - `isLight(hex: string): boolean`: WCAG relative luminance > 0.5.
    - `contrast(a, b): number`: the WCAG ratio.
    - `mix(a, b, t): string`: `#rrggbb`, where t=0 gives a and t=1 gives b.
    - `deriveTokens(base: Base8): Record<string, string>`: keys are `--name`.

- [ ] **Step 1: Write failing tests in `src/theme/derive.test.ts`**
  - `THEMES` has 18 entries. The ids equal the Global Constraints list, in order, and are unique.
  - `contrast(t.base.text, t.base.bg) >= 4.5` for every theme. Measured lowest: Solarized Light, 4.99.
  - `isLight(t.base.bg)` is true exactly for `light, sunny-room, paper, catppuccin-latte, solarized-light, pink`.
  - Covers every token: read `src/styles.css` with `node:fs`. Take the `:root {` block's custom property names from `--bg` through `--syn-invalid`, in file order. `Object.keys(deriveTokens(any))` must equal that list exactly. This keeps the derivation in step when someone adds a token.
  - Checks on the Nord base:
    - `--bg` is `#2e3440`, `--syn-keyword` is `#81a1c1`, `--tint` is `"255, 255, 255"`.
  - Checks on the Light base:
    - `--tint` is `"0, 0, 0"`.
    - `--on-accent` has contrast ≥ 3 with `--accent`.
  - `mix("#000000", "#ffffff", 0.5)` is `"#808080"`.

- [ ] **Step 2: Run `pnpm vitest run src/theme/derive.test.ts`.** Expected: FAIL (modules missing).

- [ ] **Step 3: Implement `themes.ts`.** Use the spec table values, and Pink per the ruling.

- [ ] **Step 4: Implement `derive.ts` with this mapping.**
  - D means a dark bg and L means a light bg, using `isLight(bg)`.
  - "Fixed D" means today's value from the `styles.css` `:root` block. "Fixed L" means the value from `pink.css`.

| Token | Value |
|---|---|
| `--bg` `--sidebar` `--raised` `--text` `--muted` `--accent` `--syn-keyword` `--syn-string` | `bg` `side` `raised` `text` `muted` `accent` `keyword` `string` |
| `--chrome` | `mix(side, raised, 0.35)` |
| `--popover` | `raised` |
| `--tint` | D `"255, 255, 255"`, L `"0, 0, 0"` |
| `--glass` | raised as an `"r, g, b"` triple |
| `--hover` `--pressed` | `rgba(var(--tint), 0.06)` / `0.1` |
| `--border` `--border-strong` | `rgba(var(--tint), 0.08 / 0.16)` for D, `0.1 / 0.18` for L |
| `--titlebar-line` | D `#000000`, L `mix(side, text, 0.12)` |
| `--faint` | `mix(muted, bg, 0.25)` |
| `--line-number` | `mix(muted, bg, 0.35)` |
| `--code-text` `--link` `--tag` | `text`, `accent`, `keyword` |
| `--accent-hover` | `mix(accent, D #ffffff / L #000000, 0.2)` |
| `--accent-soft` `--accent-line` | accent as rgba at 0.2 / 0.6 |
| `--selection` | accent as rgba at D 0.38 / L 0.25 |
| `--on-accent` | `#ffffff` if `contrast("#ffffff", accent) >= 3`, else `#1d1d1f` |
| danger / git / warn / ok / caution tokens, `--syn-number` `--syn-meta` `--syn-type` `--syn-def` `--syn-fn` `--syn-comment` `--syn-invalid` | Fixed D / Fixed L |

- [ ] **Step 5: Write `THIRD_PARTY_NOTICES.md`.** One short entry per palette: name, author, license, source URL. Check each license at its source before writing it.
  - Dracula: MIT, github.com/dracula/dracula-theme
  - Nord: MIT, github.com/nordtheme/nord
  - Tokyo Night: MIT, github.com/enkia/tokyo-night-vscode-theme
  - Catppuccin: MIT, github.com/catppuccin/catppuccin
  - One Dark: MIT, github.com/atom/atom (packages/one-dark-syntax)
  - Solarized: MIT, github.com/altercation/solarized
  - Gruvbox: MIT, github.com/morhetz/gruvbox
  - GitHub Primer primitives: MIT, github.com/primer/primitives

- [ ] **Step 6: Run `pnpm vitest run src/theme/derive.test.ts` and `pnpm exec tsc --noEmit`.** Expected: PASS, clean.

- [ ] **Step 7: Commit.**
  - Commit 1: `feat: theme table and token derivation`, with the 3 `src/theme` files.
  - Commit 2: `docs: third-party notices for theme palettes`.

### Task 2: Apply themes, customization and scene flag

**Files:**
- Modify: `src/theme/theme.ts`, `src/theme/theme.test.ts`

**Interfaces:**
- Consumes: Task 1 (`THEMES`, `findTheme`, `Base8`, `ThemeId`, `deriveTokens`, `isLight`).
- Produces. All of these except the `load*` functions emit `"theme-changed"`:
  - `loadTheme(): ThemeId` (unknown → `"dark"`) and `setTheme(id: ThemeId): void` (clears `theme-custom`).
  - `loadCustom(): Base8 | null`: null unless the JSON is valid, all 8 fields are `#rrggbb`, and `base === loadTheme()`.
  - `setCustom(colors: Base8): void` and `resetCustom(): void`.
  - `loadScene(): boolean` and `setScene(on: boolean): void`.
  - `activeBase(): Base8`: the custom colors, else the theme's base.
  - `initTheme(): void`, unchanged signature. Its storage listener reacts to all three keys.
- Applying:
  - Always set `dataset.theme = id`.
  - If (`dark` or `pink`) and no custom: remove every token name `deriveTokens` returns, plus `color-scheme`, from `documentElement.style`.
  - Otherwise: `style.setProperty` for each derived token, and set `style.colorScheme` to `light` or `dark` by `isLight(bg)`.

- [ ] **Step 1: Failing tests in `theme.test.ts`.**
  - Extend the existing stubs: `documentElement.style` gets a fake with `setProperty` / `removeProperty` backed by a Map.
  - Keep both existing tests.
  - `setTheme("dark")` and `setTheme("pink")` leave the style map empty. This is the "match today exactly" test.
  - `setTheme("nord")` sets `--bg` to `#2e3440`. A later `setTheme("dark")` empties the map. (Review Focus 2.)
  - `setCustom({...nord, bg:"#000000"})` gives `--bg` `#000000`. `setTheme("ember")` then makes `loadCustom()` null.
  - Corrupt values return null: `theme-custom = "{"`, the wrong shape, or a `base` that differs from the current theme. (Review Focus 1.)
  - `initTheme()`: capture the `storage` handler from a stubbed `window.addEventListener`. Calling it with `{ key: "theme-custom" }` and `{ key: "theme-scene" }` re-applies and emits. (Review Focus 3.)

- [ ] **Step 2: Run `pnpm vitest run src/theme/theme.test.ts`.** Expected: the new tests FAIL.

- [ ] **Step 3: Implement it in `theme.ts`.** Type callers: change `Theme` to `ThemeId` in `SettingsPane.tsx` only if tsc requires it, as a one-line import change.

- [ ] **Step 4: Run `pnpm test` and `pnpm exec tsc --noEmit`.** Expected: all pass, clean.

- [ ] **Step 5: Commit `feat: apply any theme, custom colors and scene flag`.**

### Task 3: Terminal colors and palette commands

**Files:**
- Create: `src/panes/terminalTheme.ts`, `src/panes/terminalTheme.test.ts`
- Modify: `src/panes/TerminalPane.tsx` (move `DARK` / `PINK` out; `xtermTheme` calls `terminalTheme`)
- Modify: `src/palette/commands.ts`, `src/palette/commands.test.ts`

**Interfaces:**
- Consumes: `loadTheme`, `loadCustom`, `activeBase`, `setTheme`, `THEMES`, `isLight`.
- Produces: `terminalTheme(id: ThemeId, custom: Base8 | null, base: Base8)`, which returns an xterm `ITheme`.
  - `dark` with no custom → `DARK` exactly.
  - `pink` with no custom → `PINK` exactly.
  - Otherwise: `{ ...(isLight(base.bg) ? PINK : DARK), background: bg, foreground: text, cursor: text, cursorAccent: bg, selectionBackground: accent + "59" }`.

- [ ] **Step 1: Failing tests.**
  - `terminalTheme.test.ts`: the Dark and Pink identities. `solarized-light` uses the `PINK` ANSI `red` (`#cd3131`) and its own background `#fdf6e3`. `nord` uses `DARK`'s `red` and background `#2e3440`. (Review Focus 4.)
  - `commands.test.ts`:
    - There are 18 commands whose id starts with `theme-`.
    - `theme-tokyo-night` has the label `"Theme: Tokyo Night"`.
    - Running it stores `tokyo-night`.
    - Update any total-count assertion.

- [ ] **Step 2: Run the two test files.** Expected: FAIL.

- [ ] **Step 3: Implement it.**
  - `commands.ts`: `THEMES.map(t => ({ id: \`theme-${t.id}\`, label: \`Theme: ${t.name}\`, run: () => setTheme(t.id) }))` replaces the two literal entries. Keep their position.
  - `TerminalPane.tsx`: `xtermTheme = () => terminalTheme(loadTheme(), loadCustom(), activeBase())`.

- [ ] **Step 4: Run `pnpm test` and tsc.** Expected: pass.

- [ ] **Step 5: Commits.**
  - `refactor: move terminal palettes to terminalTheme` (move only).
  - `feat: terminal colors follow any theme`.
  - `feat: one palette command per theme`.

### Task 4: Scene art in the new-tab pane

**Files:**
- Create: `src/theme/scenes/{neon-night,harbor-lights,sunny-room}.svg`, copied byte-for-byte from `docs/superpowers/specs/2026-12-06-v02-scenes/`.
- Create: `src/theme/scenes.ts`, `src/theme/scenes.test.ts`
- Modify: `src/notes/NewTabPane.tsx`, `src/styles.css`

**Interfaces:**
- Consumes: `loadTheme`, `loadScene`, the `theme-changed` event (`on` from `src/lib/events`).
- Produces: `sceneFor(id: ThemeId, sceneOn: boolean): string | null`, which returns the bundled URL (a Vite `import url from "./scenes/x.svg"`).

- [ ] **Step 1: Failing test `scenes.test.ts`.**
  - `sceneFor("neon-night", true)` is a string ending `neon-night.svg` (or a `data:` URL).
  - `sceneFor("neon-night", false)` is null.
  - `sceneFor("nord", true)` is null. (Review Focus 5.)
  - Each of the 3 pixel ids returns a distinct value.

- [ ] **Step 2: Run it.** Expected: FAIL.

- [ ] **Step 3: Implement it.**
  - `scenes.ts`.
  - `NewTabPane` keeps the scene URL in state, re-read on `theme-changed`. It renders `<img className="newtab-scene" src alt="" aria-hidden />` as the first child of `.newtab` when the URL is non-null.
  - CSS:
    - `.newtab { position: relative }`.
    - `.newtab-scene { position:absolute; inset:0; width:100%; height:100%; object-fit:cover; object-position:center bottom; pointer-events:none; image-rendering:pixelated; z-index:0 }`.
    - The existing list gets `position:relative; z-index:1`.

- [ ] **Step 4: Run `pnpm test` and tsc.** Expected: pass.

- [ ] **Step 5: Commits.**
  - `feat: bundle the three pixel scenes` (the 3 SVGs).
  - `feat: scene art in empty tabs` (scenes.ts, its test, NewTabPane, styles.css: 4 files).

### Task 5: Theme section: card grid, Scene art, Customize

**Files:**
- Create: `src/settings/ThemeSection.tsx`
- Modify: `src/settings/SettingsPane.tsx` (the theme branch renders `<ThemeSection />`; drop the now-unused theme state and imports)
- Modify: `src/theme/themes.ts` (add `themeLabel`), `src/theme/derive.test.ts` (its test), `src/styles.css`

**Interfaces:**
- Consumes: everything in Task 2, plus `THEMES`, `PIXEL_THEMES`, `sceneFor`.
- Produces: `themeLabel(id: ThemeId, customized: boolean): string`, e.g. `"Nord"` or `"Nord (custom)"`.

**Layout:** mockup variant B.
- Group "Theme" holds a grid of 18 cards, `repeat(auto-fill, minmax(112px, 1fr))`, gap 10px.
  - Each card is a `<button>` with a mini window drawn in its base colors: a side strip, a bg area, two text lines (text, muted), and an accent dot. Pixel themes show their scene instead (`object-fit: cover`, bottom).
  - Below it: the name in `--fs-meta`.
  - Active card: a 2px `var(--border-strong)` ring.
- Row "Scene art", hint "Small pixel scene in empty tabs": a checkbox styled like the existing settings toggles.
- Row "Colors", hint `Copies this theme to "Custom"`: a "Customize…" button that shows the panel.
- Panel: 8 rows, each with a label, `<input type="color">`, and the hex in `--font-mono`. Labels: Background, Sidebar, Raised, Text, Muted, Accent, String, Keyword.
  - Every change calls `setCustom`, which saves as you go and gives the live preview (the whole app is the preview).
  - Footer: "Saved as you go" (faint), and a "Reset" button that calls `resetCustom()`.
- The heading shows `themeLabel(...)` of the current state.

- [ ] **Step 1: Failing test** in `derive.test.ts`: `themeLabel("nord", true)` is `"Nord (custom)"` and `themeLabel("nord", false)` is `"Nord"`.

- [ ] **Step 2: Implement it.**
  - `themeLabel`.
  - `ThemeSection`, re-reading on `theme-changed`.
  - The CSS, with tokens only.

- [ ] **Step 3: Run `pnpm test` and tsc.** Expected: pass.

- [ ] **Step 4: Commits.**
  - `feat: theme label for customized themes` (themes.ts + test).
  - `feat: theme card grid with scene art and customize` (ThemeSection, SettingsPane, styles.css).

### Task 6: Hand check and PR

- [ ] `cargo test --manifest-path src-tauri/Cargo.toml`, `pnpm test`, `pnpm exec tsc --noEmit`: all green.
- [ ] Check in `pnpm tauri dev`. Don't capture the screen; ask the owner for screenshots.
  - Dark and Pink look unchanged.
  - Nord, Solarized Light and Gruvbox look right in: the editor, terminal, Today, palette, status bar and graph.
  - The Scene art toggle with Neon Night shows the scene in ⌘T; with Nord it shows nothing.
  - Customize → Accent updates live. Reset restores it. The heading shows "(custom)".
  - The capture window follows a theme change.
  - ⌘K "Theme: Dracula" works.
- [ ] Fetch, merge `origin/dev`, push, open the PR to `dev`, and confirm `gh pr view --json mergeable`. PR body: what/why/evidence, the Pink ruling, the notices, and "no network/capability changes".
