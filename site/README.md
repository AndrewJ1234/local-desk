# Landing page

Static portfolio page for local-desk: plain HTML + CSS, no build, no JS. Animated app demo is pure CSS (16s loop; respects reduced motion).

Preview: open `site/index.html` in a browser.

## Deploy on Vercel
1. New Project, import this repo.
2. Root Directory: `site`.
3. Framework Preset: "Other". No build command, no output directory.

The repo must be public for the "View on GitHub" button to work.

Test: `npx vitest run site/page.test.ts`
