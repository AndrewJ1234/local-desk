# Open tabs in ⌘K Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** ⌘K lists open editor/note tabs; picking one focuses it.

**Architecture:** `openEditorTabs()` in `src/shell/panes.ts` reads the active dock of Code and Notes; `Palette.tsx` renders an "Open tabs" group and selects with `shell.switchWorkspace` + `openPane`.

**Tech Stack:** React, cmdk, dockview, vitest.

**Spec:** `docs/superpowers/specs/2026-12-04-open-tabs-palette-design.md`

## Global Constraints
- No terminals, no other projects' docks, no unopened notes. No new keys or screens.

## Review Focus
- Same file open in two splits of one workspace → listed once.
- Same path open in Code and Notes → listed once per workspace.
- No tabs open → group hidden.

---

### Task 1: `openEditorTabs()` helper

**Files:** Modify `src/shell/panes.ts`; Test `src/shell/panes.test.ts`

**Produces:** `openEditorTabs(): Array<{ ws: "code" | "notes"; path: string }>`

- [ ] Test `describe("openEditorTabs")`: Code dock with editors a.ts, a.ts (split), a terminal; Notes dock with n.md → `[{ws:"code",path:"/p/a.ts"},{ws:"notes",path:"/n/n.md"}]`.
- [ ] Run `pnpm vitest run src/shell/panes.test.ts` → FAIL.
- [ ] Implement: for `ws` of `["code","notes"]`, `apis.get(ws)?.panels`, keep `kind === "editor"`, dedupe by path.
- [ ] Run → PASS. Commit `feat: list open editor tabs for the palette`.

### Task 2: "Open tabs" group in ⌘K

**Files:** Modify `src/palette/Palette.tsx`

**Consumes:** `openEditorTabs()`, `tabHints(paths)` from `src/code/tabOrder.ts`.

- [ ] Render group after Commands when non-empty; item value `` `${basename}${HIDDEN}${ws}${path}` ``; row `.file-row` with `.file-name` + `.file-dir` hint.
- [ ] onSelect: `props.onClose(); shell.switchWorkspace(ws); openPane(ws, { kind: "editor", path })`.
- [ ] `pnpm tsc --noEmit` and `pnpm vitest run` → pass. Commit `feat: open tabs group in the command palette`.
