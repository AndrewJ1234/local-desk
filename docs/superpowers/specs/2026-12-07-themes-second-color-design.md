# Themes: a second color for each (60 / 30 / 10)

**Why.** Owner rule: every screen = primary 60 / secondary 30 / accent 10; neutral greys don't count. Most of the 18 themes are background + accent only. Pink Today got its secondary in PR #12; this does the rest.

**Approved (owner, 2026-12-07, mockup `themes-colors.html`, "the proposed are all good").** One hand-picked second color per theme, chosen to contrast in hue with that theme's accent. Accent and background stay as they are.

**Where it shows (my call, owner left default):** Today only, the same spots as Pink Today: glance strip background, habit chip background, their hairlines; checked chips use the accent tint. Other pages later.

**Approaches.** (a) 9th field in `Base8`: makes it editable in Customize but breaks stored custom colors (they need all fields). (b) Per-theme `second` beside `base`, passed to `deriveTokens`: custom colors keep the theme's second. Picked (b).

**Non-goals.** Customize UI for the second color; Pink accent change outside Today; other pages.

**Values.** dark #211c29 · light #f5f0e6 · pink #fdeef3 · neon-night #132a3a · harbor-lights #2a1530 · sunny-room #e4ecdc · ember #18202a · deep-sea #132a45 · paper #e3e8ec · dracula #3d2a3f · nord #36433d · tokyo-night #2a2540 · catppuccin-mocha #1f3038 · catppuccin-latte #f7e6dc · github-dark #14261d · one-dark #33303f · solarized-light #dcefe8 · gruvbox-dark #2b3836
