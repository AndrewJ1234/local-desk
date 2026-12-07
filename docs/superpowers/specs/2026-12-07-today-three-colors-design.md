# Today page: three colors (Pink theme)

Small change. Owner picked variant A on 2026-12-07 (mockup: `.superpowers/brainstorm/7200-1796658714/content/today-colors.html`).

## Why
The owner said the Today page in Pink "feels like it is lacking something". In practice it is one hue: pink borders, pink capture fill, pink pills and mauve text, and the accent barely shows. The owner's rule is three colors split 60 / 30 / 10.

## Goal
The Today page in the Pink theme reads as three colors:
- **60% white**: the page and the capture field.
- **30% pink** (`#fdeef3`): surfaces only, meaning the glance strip and the habit chips.
- **10% teal** (`#1f9e8f`): the habit meter, checked habit chips, capture dots in "Your day", the active news tab underline, stock gains and the capture field's focus ring.
- Text goes to neutral greys (`#1d1d1f` / `#6e6e73` / `#8e8e93`) instead of mauve. Borders become light pink hairlines.

Raycast rules apply: 1px hairlines, no shadows, existing radii and keycaps.

## Non-goals
- Other screens and the Dark theme. They follow later, one screen at a time.
- The rest of the Pink theme stays as it is: hot-pink status bar, pane tabs, links.
- No layout changes and no calendar card. The calendar is the next design conversation.

## Approaches
- **A (picked): scoped tokens.** Add one `:root[data-theme="pink"] .today { … }` block in `src/theme/pink.css` that overrides `--accent`, `--border`, `--muted`, `--faint` and `--raised`. Add a few `styles.css` tweaks where Today hard-codes a neutral: the glance background, the capture-dot colour and the tab underline. Most of the page already reads `var(--accent)`, so it follows automatically.
- B: change `--accent` across the whole Pink theme. Rejected because it repaints habits, finance and date chips, which the owner hasn't seen.
- C: a new "Pink + teal" theme. Rejected as an extra theme to maintain for one page.

## Proof
- `theme.test.ts` (or a sibling test) checks that the Today block defines the teal accent and the neutral text greys.
- A screenshot of the real app's Today page for the owner to compare against mockup A.

## Builder's calls
Exact hairline shades (`#f6d3df` / `#efbfd0`) and the chip's checked fill (teal at 14%) are taken from the mockup and can be tuned when compared side by side.
