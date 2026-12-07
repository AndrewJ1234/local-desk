# v0.2: Settings page, themes, welcome note and tour: design

**Date:** 2026-12-06 · **Size:** project (three phases, one PR each) · **Mockup:** `2026-12-06-v02-themes-mockup.html` (layout B) · **Scene art:** `2026-12-06-v02-scenes/*.svg`

## Why
v0.1.0 is public. New users open it and don't know what's there. Today every setting is a ⌘K command, and the only themes are Dark and Pink. v0.2 makes the app easy to learn and lets people make it their own.

## Goals
1. **Settings page**: one screen for every setting that is now only a ⌘K command.
2. **Themes**: 18 built-in themes, a "Scene art" toggle, and "Customize" (8 colors) with Reset.
3. **Welcome note**: created on first launch. Palette command "Help: Open Welcome".
4. **First-run tour**: short step-by-step hints over the panes, shown once.

Build order: Settings → Themes (they live in Settings) → Welcome → Tour.

## Non-goals (now)
- Importing VS Code theme JSON files (possible follow-up; logged in BACKLOG).
- Animated scenes, or scenes for themes other than the three pixel ones.
- Per-pane themes, fonts or font-size settings, keymap presets.
- Sharing or exporting themes.

## Anti-goals
- Art behind text. Scene art shows only in **empty** panes (the new-tab pane). A full backdrop behind every pane was rejected as too distracting.
- Copying unlicensed art. All three scenes are original (markimoo09's work was only a quality bar).
- Looking vibe-coded. Calm and compact, neutral grey selection, no emoji, no boxed icon tiles. Follow `.superpowers/design/` (Raycast DESIGN.md + Apple type).
- Any network call. Themes, scenes and the tour are all bundled with the app.

## Approaches

### Themes (picked: A)
- **A, 8 base colors per theme; the app derives the rest.** Each theme is 8 hex values: bg, sidebar, raised, text, muted, accent, string, keyword. One function maps them to the app's 83 CSS tokens (`src/styles.css`), mixing shades for hover, borders, faint and so on. Customize edits those same 8 values. 18 themes stay one small table, and Customize comes almost free.
- B, one hand-tuned CSS file per theme (83 values each, like `pink.css`): 18 × 83 values to keep in step, and Customize would still need A.
- C, import VS Code theme JSON: their token model differs from ours, and users would have to download files. Deferred.

### Settings page (picked: A)
- **A, a Settings tab in the main window** (opened with ⌘, as in Cursor/VS Code). Left: section list. Right: that section's controls. It reuses the existing pane and tab system.
- B, a separate window: a second webview, and focus and window bookkeeping to handle.
- C, keep everything in ⌘K: this is the thing being fixed.

## Decided

### Settings page
- ⌘, (`CmdOrCtrl+,`, unused today) and the palette command "Settings: Open" open it as a tab. Opening it again focuses the existing tab. Add it to `src/actions.json` like the other shortcuts, so menu, palette and keymap stay one list.
- Sections, each covering what `settings.rs` already stores:
  - **General**: project folder, launch at login, AI command.
  - **Shortcuts**: capture, dictation.
  - **Journal**: nudge on/off, nudge time.
  - **Screen time**: pause.
  - **Weather**: cities.
  - **Theme**: see below.
- Every control writes through the existing Tauri setting commands and their validation (`clean_ai_command`, `parse_nudge_time` and so on). The page adds no new storage. The ⌘K setting commands stay.

### Theme section (layout B, mockup)
- A card grid like macOS Appearance. Each card shows a mini app preview in the theme's colors. The three pixel themes show their scene instead, filling the card. Selection is a neutral grey ring.
- The 18 themes and their 8 base colors (bg, side, raised, text, muted, accent, string, keyword), copied from the mockup:

| Theme | bg | side | raised | text | muted | accent | string | keyword | light? |
|---|---|---|---|---|---|---|---|---|---|
| Dark | #0d0d0d | #101111 | #1b1c1d | #f5f5f7 | #a1a1a6 | #0a84ff | #fc6a5d | #fc5fa3 | |
| Light | #ffffff | #f5f5f7 | #e8e8ed | #1d1d1f | #6e6e73 | #0a84ff | #c41a16 | #9b2393 | yes |
| Pink | #1a1016 | #1f141b | #2a1c25 | #fbe9f2 | #c9a3b6 | #ff6fae | #ffb38a | #ff6fae | |
| Neon Night | #12101f | #0e0c19 | #1d1a30 | #ece8ff | #9a93c0 | #ff7eb6 | #5ee7ff | #ff7eb6 | |
| Harbor Lights | #140f1c | #100b17 | #211a2c | #f3ecff | #a497b8 | #ffc857 | #ffc857 | #ff5fd2 | |
| Sunny Room | #fbf5ea | #f3ead9 | #ecdfc8 | #4a3426 | #8a6f5a | #e88a3c | #a35d2a | #c0563b | yes |
| Ember | #141110 | #100d0c | #1f1a17 | #f2e6d8 | #a8988a | #ff9f43 | #ffcf70 | #ff7a59 | |
| Deep Sea | #0b1622 | #08111b | #12202f | #d8e6f2 | #8aa1b5 | #2ec4b6 | #7ee0c3 | #5fa8ff | |
| Paper | #f7f3ea | #efe9dc | #e7e0cf | #1f1d1a | #6b655b | #b4532a | #7a5c2e | #b4532a | yes |
| Dracula | #282a36 | #21222c | #343746 | #f8f8f2 | #9aa0c4 | #bd93f9 | #f1fa8c | #ff79c6 | |
| Nord | #2e3440 | #272c36 | #3b4252 | #eceff4 | #9aa3b5 | #88c0d0 | #a3be8c | #81a1c1 | |
| Tokyo Night | #1a1b26 | #16161e | #24283b | #c0caf5 | #787c99 | #7aa2f7 | #9ece6a | #bb9af7 | |
| Catppuccin Mocha | #1e1e2e | #181825 | #313244 | #cdd6f4 | #a6adc8 | #cba6f7 | #a6e3a1 | #cba6f7 | |
| Catppuccin Latte | #eff1f5 | #e6e9ef | #dce0e8 | #4c4f69 | #6c6f85 | #8839ef | #40a02b | #8839ef | yes |
| GitHub Dark | #0d1117 | #010409 | #161b22 | #e6edf3 | #8d96a0 | #2f81f7 | #a5d6ff | #ff7b72 | |
| One Dark | #282c34 | #21252b | #2c313a | #abb2bf | #7f848e | #61afef | #98c379 | #c678dd | |
| Solarized Light | #fdf6e3 | #eee8d5 | #e8e1cc | #586e75 | #93a1a1 | #268bd2 | #2aa198 | #859900 | yes |
| Gruvbox Dark | #282828 | #1d2021 | #3c3836 | #ebdbb2 | #a89984 | #fabd2f | #b8bb26 | #fb4934 | |

- **Dark and Pink must look exactly as they do today.** Keep their hand-tuned token values (`styles.css`, `pink.css`) as overrides on top of the derived values, so no current user sees a change.
- **Scene art** toggle, off by default. On, with a pixel theme active, the new-tab pane shows that theme's scene, bottom-aligned (`preserveAspectRatio="xMidYMax slice"`), under its existing content. The scenes are the three SVGs in `2026-12-06-v02-scenes/`. With non-pixel themes the toggle does nothing.
- **Customize**: 8 color inputs prefilled from the current theme, a live preview, and "Reset" back to the base theme. A customized theme shows as "<base> (custom)".
- Storage: theme id, custom colors and the scene toggle stay in localStorage, like today's `theme` key: a UI preference, not personal data. Other windows follow changes through the existing storage event (`initTheme`).
- The palette keeps "Theme: …" commands, one per theme. They replace today's two.

### Welcome note
- On first launch (a new `onboarded: bool` in `settings.json`, default false), create `Welcome.md` in the notes folder with `create_note_in`, open it, then set `onboarded = true`.
- Content: what each pane is, 6–8 key shortcuts read from `src/actions.json` (⌘K, ⌘P, ⌘1–⌘6, ⌘B, ⌘,) plus dictation (Alt+Space), where the data lives, and the privacy promise in plain words.
- If the user deletes it, it is never re-created on its own. "Help: Open Welcome" opens it, writing it again first if it is missing.
- Existing users (settings file already present) get `onboarded = true` on upgrade: no surprise note.

### First-run tour
- Starts after the welcome note on first launch. "Help: Start Tour" replays it.
- 5 steps, one small anchored popover each: (1) workspaces ⌘1–⌘6 (Browser, Today, Code, Notes, Habits, Finance), (2) ⌘K palette, (3) sidebar ⌘B, (4) Code: editor + terminal (Ctrl+`), (5) Settings and themes (⌘,).
- Each step has Next, Back and Skip. Esc skips. The rest of the app stays usable. No dimmed overlay over the whole window; only the target gets a subtle outline.

### Privacy (vision §6)
- No new network calls, capabilities or CSP changes.
- The welcome note is written in the notes folder through the existing guarded path (`PathGuard`). This is the only data-folder write; it is privacy-critical and needs a test that it cannot write outside the notes folder.
- `onboarded` goes in `settings.json` (config dir, not the data folder).

### Attribution
- Dracula, Nord, Tokyo Night, Catppuccin, One Dark, Solarized, Gruvbox and GitHub's Primer colors are published under permissive licenses (MIT/ISC). Add a `THIRD_PARTY_NOTICES.md` entry per palette with its license and source.

## Phases (one PR each to `dev`)
1. **Settings page**: tab, ⌘,, sections, wired to the existing commands.
2. **Themes**: token derivation, 18 themes, Theme section grid, Scene art, Customize and Reset, palette commands, notices.
3. **Welcome and tour**: `onboarded` flag, welcome note, Help commands, 5-step tour.

## Left to the builder (my calls; the owner can override)
- The exact formula that derives the 83 tokens. Check it: text on bg ≥ 4.5:1 contrast for every built-in theme (as a test), and Dark and Pink match today's values exactly (as a test).
- Settings control styling (toggles, inputs, the weather city list): match Raycast DESIGN.md.
- Where each tour popover anchors, and its arrow.
- Welcome note wording (plain, short; owner reviews it in the PR).
- Verification per PR: unit tests plus a screenshot of the new UI from the running app (the owner provides screenshots if needed).
