# Code tabs by folder + ⌃` terminal — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Code file tabs sort by path and show their nearest folder; ⌃` opens, hides and shows a terminal under the file.

**Architecture:** Pure helpers in `src/code/tabOrder.ts` (tree order, insert index, folder hints). `openPane` moves a new Code editor tab to its sorted index. `GuardedTab` shows the hint (project root from a React context set by the Code dock). ⌃` is a native View menu item → `menu://app` → `toggleBottomTerminal(api)` in `panes.ts`; the terminal it makes carries `below: true` in its params (kept in the saved layout); hide/show = dockview maximize/exit-maximize of the file group.

**Tech Stack:** React 19 + TypeScript, dockview-react 8.8.3, Tauri 2 menu (Rust), vitest, cargo test.

**Spec:** `docs/superpowers/specs/2026-11-22-code-tabs-by-folder-design.md`

## Global Constraints
- Code workspace only; Notes tabs unchanged.
- ⌘T unchanged. Each commit < 5 files and type-checks alone.
- UI only + one menu item: no data-folder I/O, SQLite, network or capability change.

## Review Focus
- A file outside the project root (path not under root): hint = its parent folder name, no crash. → Task 1 test.
- Two tabs with identical hint+name all the way up (same relative path in two roots): stop at the root, no infinite loop. → Task 1 test.
- A group with only terminals, then a file opens: file goes before the first terminal (index 0). → Task 1 test.
- ⌃` while a terminal from an older session (restored layout, `below: true`) exists: reuse it, don't make a second one. → Task 4 test.
- ⌃` pressed while the hidden terminal's project is not the active one: acts on the active project's dock only. → Task 4 (uses `workspaceApi("code")`).

---

### Task 1: Pure tab-order helpers

**Files:** Create `src/code/tabOrder.ts`, `src/code/tabOrder.test.ts`

**Interfaces — Produces:**
- `compareTreePaths(a: string, b: string): number` — segment by segment; where one side is a folder and the other a file at the same depth, the folder comes first; else case-insensitive name compare.
- `insertIndex(tabs: Array<{ path?: string }>, path: string): number` — `tabs` is the group's panels in order; `path` undefined = terminal/other. Result: index before the first non-file tab, after every file tab that sorts before `path`.
- `tabHints(paths: string[], root?: string): Map<string, string>` — hint per path: `""` for a file directly in `root`; else the nearest folder plus `/` (`"ui/"`); paths whose hint+name clash get one more folder each round until unique or the root is reached. Without `root`, or a path outside it, use the path's own folders.

- [ ] Step 1: tests — `compareTreePaths`: `["/p/a/z.ts","/p/b.ts","/p/a/b/c.ts"]` sorted → `["/p/a/b/c.ts","/p/a/z.ts","/p/b.ts"]`. `insertIndex([{path:"/p/a.ts"},{path:"/p/c.ts"},{}], "/p/b.ts") === 1`; `insertIndex([{}], "/p/x.ts") === 0`; `insertIndex([{path:"/p/a.ts"},{}],"/p/z.ts") === 1`. `tabHints(["/p/README.md","/p/f/src/components/ui/Button.tsx"], "/p")` → `""`, `"ui/"`. Clash: `["/p/web/ui/index.ts","/p/admin/ui/index.ts"]` → `"web/ui/"`, `"admin/ui/"`. Same relative path under no root clash forever: `["/a/x/i.ts","/b/x/i.ts"]` with root `"/"`→ distinct, and `["/p/x/i.ts","/p/x/i.ts"]` → returns without looping.
- [ ] Step 2: `pnpm exec vitest run src/code/tabOrder.test.ts` → FAIL (module missing).
- [ ] Step 3: implement.
- [ ] Step 4: same command → PASS.
- [ ] Step 5: commit `feat: helpers to sort Code tabs by folder and name their folder`.

### Task 2: New Code file tabs go to their sorted place

**Files:** Modify `src/shell/panes.ts` (`openPane`), `src/shell/panes.test.ts`

**Interfaces — Consumes:** `insertIndex` (Task 1).

- [ ] Step 1: test in `panes.test.ts` "puts a new code file tab at its sorted place": fake api whose `addPanel` returns a panel `{ group: { panels: [a.ts, c.ts, terminal, <new>] }, api: { moveTo: spy } }`; `openPane("code", { kind: "editor", path: "/p/b.ts" })` → `moveTo` called with `{ group, index: 1 }`. And `openPane("notes", editor)` → no `moveTo`.
- [ ] Step 2: run → FAIL.
- [ ] Step 3: in `openPane`, for `ws === "code"`, `params.kind === "editor"` and no `position`: take the panel `addPanel` returns, compute `insertIndex` over the group's other panels (`params.path` for editors), `moveTo({ group, index })` when it differs from its current index.
- [ ] Step 4: `pnpm exec vitest run src/shell/panes.test.ts` → PASS; `pnpm exec tsc --noEmit` clean.
- [ ] Step 5: commit `feat: new Code file tabs open at their folder-sorted place`.

### Task 3: Folder hint on the tab; × no longer covers the name

**Files:** Modify `src/shell/Shell.tsx` (`GuardedTab`, `WorkspaceDock`), `src/styles.css`

**Interfaces — Consumes:** `tabHints` (Task 1).

- [ ] Step 1: `const TabRoot = createContext<string | undefined>(undefined)` in Shell.tsx; `WorkspaceDock` wraps `DockviewReact` in `<TabRoot.Provider value={ws === "code" ? defaultCwd ?? "" : undefined}>`.
- [ ] Step 2: `GuardedTab`, for editor params only and when the context is not `undefined`: re-render on `props.containerApi.onDidAddPanel/onDidRemovePanel`; hint = `tabHints(editor paths of props.api.group.panels, root).get(path)`; render `<span className="tab-dir">{hint}</span>` before `DockviewDefaultTab` when non-empty; `title` = path relative to root on the wrapper span.
- [ ] Step 3: CSS: `.tab-dir { color: var(--faint); font-size: 11px; margin-right: 3px; }` (left padding of the tab stays). × fix: on `.dv-inactive-tab:hover` the action is `position: static` (takes its own room), so the name never sits under it; drop the floating background rule.
- [ ] Step 4: `pnpm exec tsc --noEmit`; render with `.superpowers/render/shot4.mjs` adapted (layout with 4 editor panels incl. two `index.ts`, `HOVER` on an inactive tab) in Pink → hints visible, × beside the name.
- [ ] Step 5: commit `feat: Code tabs show their nearest folder; hover × keeps its own room`.

### Task 4: ⌃` toggles a terminal under the file

**Files:** Modify `src-tauri/src/app_menu.rs`, `src/shell/panes.ts` (+ test), `src/shell/Shell.tsx`, `src/palette/commands.ts` + `src/shell/actions.ts` (second commit if over 4 files), `src/panes/TerminalPane.tsx`

**Interfaces — Produces:** `PaneParams` terminal gets `below?: boolean`; `toggleBottomTerminal(api: DockviewApi): void` in `panes.ts`; menu id `toggle-terminal` → `("menu://app","toggle-terminal")`; `ShellActions.toggleTerminal(): void`.

- [ ] Step 1: Rust test in `app_menu.rs`: `event_for("toggle-terminal") == Some(("menu://app","toggle-terminal"))`, and `"Ctrl+`".parse::<tauri::menu::accelerator::Accelerator>()` (or the muda type the crate re-exports) is `Ok`. Run `cargo test --manifest-path src-tauri/Cargo.toml app_menu` → FAIL.
- [ ] Step 2: add the item to View after "Toggle Sidebar": `item("toggle-terminal", "Toggle Terminal", true, "Ctrl+`")`; route it in `event_for`. Test → PASS.
- [ ] Step 3: vitest for `toggleBottomTerminal` with fake api: (a) no `below` terminal → `addPanel` with `params.below === true`, `position: { referencePanel: <active>, direction: "below" }`; (b) `hasMaximizedGroup()` true → `exitMaximizedGroup()` + terminal `setActive`; (c) active panel is the below terminal → `maximizeGroup(<other group with an editor>)`; (d) active panel elsewhere → terminal `setActive`; (e) a restored `below` terminal is reused (no `addPanel`). Run → FAIL; implement; → PASS. New terminal: `initialHeight` = one third of the dock height when known.
- [ ] Step 4: `TerminalPane`: `props.api.onDidActiveChange(e => e.isActive && term.focus())` (disposed on unmount), so a shown or reached terminal takes the keys.
- [ ] Step 5: Shell: `onMenuApp` `"toggle-terminal"` → `switchTo("code")` then `toggleBottomTerminal(workspaceApi("code"))`; same in `ShellActions.toggleTerminal`; palette command `{ id: "toggle-terminal", label: "Toggle terminal below (⌃`)" }`.
- [ ] Step 6: `pnpm exec tsc --noEmit`, `pnpm exec vitest run`, `cargo test` all green; commit(s) `feat: ⌃\` opens, hides and shows a terminal under the file`.

### Finish
- [ ] Whole-branch review (opus), push, PR to `dev` with the hand check: sort order, hints, two `index.ts`, × on hover, ⌃` four states, ⌃` with focus in the terminal, Notes tabs unchanged.
