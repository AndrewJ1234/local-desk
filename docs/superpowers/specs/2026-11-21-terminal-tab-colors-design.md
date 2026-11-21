# Code: More Color on Terminal Tabs

**Date:** 2026-11-21
**Conforms to:** `2026-11-05-vision-design.md` (Code workspace). Builds on `2026-11-19-code-projects-design.md`.
**Owner request (2026-11-21):** "more colored terminal". Owner picked **B and C** from the mockup `.superpowers/brainstorm/76720-1795235433/content/terminal-color.html`.

## Intent
Today a terminal tab shows only an 8px dot in the project color, which is easy to miss. The owner wants the color to be obvious, and wants to give each tab its own color.

## Approaches (mockup)
- A. Tinted tabs in the project color. Most color, no new setting.
- B. A color line under the open tab; the terminal cursor and the selection in the color.
- C. A color per tab (right-click → Color), tinted like A.
- **Picked: B + C.**

## Design
1. **Color per tab.** Right-click a terminal tab → "Rename Tab…" and a "Color" submenu: the 6 space colors (blue, green, orange, red, purple, gray) and "Project Color". The checked item is the current one.
   - The color is kept in the panel's params (`color`), so it survives a restart, the same way the custom name does.
   - No color set (new tabs, and "Project Color") → the tab uses the project's color and follows it when the project color changes.
2. **Tab look.** Every terminal tab is filled with a light tint of its color. The open tab has a stronger tint and a 2px line in its color on the bottom edge. The dot goes away (the tint replaces it). Text keeps the normal theme colors, so Dark and Pink stay readable.
3. **Inside the terminal.** The cursor uses the tab's color; the selection is the color at about 35% opacity. A theme switch or a color change updates an open terminal at once.
4. Editor tabs do not change.

## Non-goals
- No colors for editor tabs, no color for the whole terminal background, no custom (non-palette) colors, no tab groups inside a project.

## Calls made by the assistant
- Tint replaces the dot (B kept the dot; with a tint, a dot repeats the same color).
- Bottom line on the open tab (B), not the top line from C's mockup.
- Tab text not tinted (C's light text is unreadable on Pink's white).

## Tests
- Pure rule `tabColor(params.color, projectColor)`: a valid tab color wins; missing or unknown → the project color.
- Terminal theme rule: cursor and selection come from the given color, for Dark and Pink.
