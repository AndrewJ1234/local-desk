# Code Projects (Switcher, Tab Colors, Rename) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Several projects open in Code, switched like Browser spaces, each with its own tabs that keep running; terminal tabs show the project color and can be renamed.

**Architecture:** A pure project-list module (local storage) plus the existing `project_dir` as the active project; one mounted dockview per project, only the active one visible and registered as the "code" workspace API; per-project layout keys; a native switcher menu; a terminal tab renderer with a color dot and in-place rename.

**Tech Stack:** React/TS, dockview-react, `@tauri-apps/api/menu`, vitest. No Rust changes expected.

**Spec:** `docs/superpowers/specs/2026-11-19-code-projects-design.md`.

## Global Constraints
- No new dependencies, no new Rust commands. `set_project_dir` stays the only writer of the active project; emit `project-changed` after it, as `openProjectFolder` does.
- Every localStorage read/write in try/catch.
- Colors: the 6 space colors from `src/browser/tabs.ts` `SPACE_COLORS` (reuse, do not copy).
- Native menus: same not-closed rule as `src/browser/menus.ts` (`ponytail:` comment).
- UI: `.superpowers/design/apple-DESIGN.md`, neutral greys, dot 8 px; the switcher button looks like the Browser space button.
- Commits: fewer than 5 hand-written files each; each type-checks alone; conventional; trailer `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus
1. Switching projects never stops a terminal of another project (docks stay mounted; no `termKill` on hide).
2. ⌘T/⌘W/openPane/palette act on the **active** project's dockview after every switch.
3. The old single `layout:code` is not lost on the first start (migration).
4. Closing a project stops only that project's terminals.

### Task 1: Project list and per-project layouts (pure)
**Files:** Create `src/code/projects.ts`, `src/code/projects.test.ts`; modify `src/shell/layoutStore.ts` (+ its test).
**Interfaces:** `type Project = { path: string; color: SpaceColor }`; `loadProjects(active: string | null): Project[]`; `saveProjects(p: Project[])`; `addProject(list, path): Project[]` (dedupe; color = first color not used, else cycle); `removeProject(list, path): Project[]` (never removes the last); `setColor(list, path, c)`; `projectName(path)` (last part); layoutStore: `saveLayoutKey(key, json)` / `loadLayoutKey(key)`, `codeLayoutKey(path) = "layout:code:" + path`, `migrateCodeLayout(path)` (moves `layout:code` to the path key once).
- [ ] Tests first (spec §5), implement, `npx tsc --noEmit`, `npx vitest run`. Commit `feat: a list of open code projects with per-project layouts`.

### Task 2: One dockview per project
**Files:** `src/shell/Shell.tsx`, `src/shell/panes.ts` (if registration needs a small change), `src/styles.css`.
**Interfaces:** Code renders `projects.map(p => <WorkspaceDock key={p.path} ws="code" layoutKey={codeLayoutKey(p.path)} color={p.color} hidden={p.path !== active} />)`; the active dock's api is registered for "code" when it mounts and on every switch; inactive docks are `display:none` (not unmounted). State `projects`/`activeProject` in Shell with setters exposed to Task 3 through `shell` actions (`switchProject(path)`, `openProject()`, `closeProject(path)`, `setProjectColor(path, c)`). `switchProject` calls `setProjectDir(path)` then `emit("project-changed")`. `closeProject` removes the dock (its terminals stop through their normal unmount) and switches to another project if it was active. The first default terminal for a new project opens in that project's folder.
- [ ] Implement; tsc + vitest. Hand checks (NOT RUN by worker): run a long command in project A, switch to B and back — still running; ⌘T in B opens a terminal in B's folder. Commit `feat: each code project keeps its own tabs, and switching keeps terminals running`.

### Task 3: Switcher, palette, tab color and rename
**Files:** `src/code/projectMenu.ts` (native menu), `src/sidebars/CodeSidebar.tsx` (switcher button in the header), `src/palette/commands.ts` (+ a dynamic "Switch to project …" list if the palette supports dynamic entries; otherwise add a static "Switch project…" that opens the menu), `src/panes/TerminalPane.tsx` and the tab renderer in `Shell.tsx` (color dot via CSS variable; right-click "Rename Tab…"; custom title in params wins over cwd name).
- [ ] Pure helper `terminalTitle(custom: string | undefined, cwd: string): string` with a test. Implement; tsc + vitest. Split commits to stay under 5 files: `feat: project switcher in the Code sidebar`, `feat: terminal tabs show the project color and can be renamed`.

### Task 4: PR and owner hand check
- [ ] PR to `dev` with the hand checks: open 3 projects, colors, switching keeps terminals running, file tree/Git follow, rename survives restart, close a project.
