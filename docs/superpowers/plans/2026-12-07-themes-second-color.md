# Themes second color: plan

Spec: `docs/superpowers/specs/2026-12-07-themes-second-color-design.md` (exact hex values live there).
Branch `feat/themes-second-color`, stacked on `feat/themes`.

## Task 1: token (commit `feat: second color for every theme`)
- `src/theme/themes.ts`: each `THEMES` entry gets `second: "<hex>"` (spec values). `t(id, name, second, ...c)` or similar; `Theme` type gets `second: string`.
- `src/theme/derive.ts`: `deriveTokens(b: Base8, second: string)` emits `"--second": second` directly after `"--popover"`.
- `src/styles.css` `:root`: `--second: #211c29;` directly after `--popover` (key-order test). `src/theme/pink.css` `:root[data-theme="pink"]`: `--second: #fdeef3;` after `--popover`.
- `src/theme/theme.ts` `apply()`: pass `findTheme(id)!.second` (custom colors keep the theme's second).
- Tests in `derive.test.ts`: key order still matches `:root`; every theme has a 6-digit hex `second` distinct from `base.raised`; `deriveTokens(get("nord"), "#36433d")["--second"] === "#36433d"`. Existing `theme.test.ts` keeps passing (dark/pink uncustomized set no inline tokens).

## Task 2: use it on Today (commit `feat: Today uses the theme's second color`)
`src/styles.css` only:
- `.glance`: `background: var(--second)`; its border and `.glance-cell + .glance-cell` dividers (both the desktop and narrow-layout rule) use `color-mix(in srgb, var(--second), var(--text) 14%)`.
- `.habit-chip`: `background: var(--second)`, border same color-mix. Hover rule stays and still wins (declared later).
- `.habit-chip.on`: `background: var(--accent-soft); border-color: transparent`.
- Evidence: headless render of Today in nord, light, dark.
