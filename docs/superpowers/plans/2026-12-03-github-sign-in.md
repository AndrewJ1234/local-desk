# Sign in to GitHub (part A) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A palette command "Sign in to GitHub" opens a Code terminal tab that runs `gh auth login` + `gh auth setup-git` and fills an empty git name/email.

**Architecture:** Terminal pane params gain an optional `run` string, typed into the shell once after spawn and then dropped from params (dockview deletes keys passed as `undefined`), so a restored tab never reruns it. The sign-in script is a constant run through `/bin/sh -c` so it works whatever the owner's login shell is. No Rust changes.

**Tech Stack:** React/TypeScript, dockview, xterm, vitest.

**Spec:** `docs/superpowers/specs/2026-12-03-github-sign-in-design.md` (part B, the status bar item, is a later plan after PR #55 merges).

## Global Constraints

- No new Rust code, no new network code in the app; `gh` runs in the owner's shell.
- Never overwrite an existing git `user.name` / `user.email`.
- Missing `gh` prints exactly: `GitHub CLI not found. Install it with: brew install gh`
- Each commit < 5 files and type-checks alone (`pnpm check` before push).

## Review Focus

- Restored layout (app restart) must not rerun the sign-in script → test that spawned params have no `run` (Task 1).
- Owner already has name/email set → script guards with `[ -n "$(git config --global …)" ] ||` (Task 2 test).
- `gh` missing → message and stop, no `gh` calls (Task 2 test).
- Login cancelled/failed → stop before setup-git and git config (Task 2 test asserts `|| exit`).
- Owner's shell is fish/bash, not zsh → script runs under `/bin/sh -c` (Task 2 test).

---

### Task 1: Terminal tabs run an optional first command once

**Files:**
- Modify: `src/shell/panes.ts:7` (terminal params), add helper
- Modify: `src/panes/TerminalPane.tsx:133-137`
- Test: `src/shell/panes.test.ts`

**Interfaces:**
- Produces: terminal `PaneParams` gets `run?: string`; `spawnedTerminalParams(params: TerminalParams, cwd: string): TerminalParams & { run: undefined }` in `src/shell/panes.ts`.

- [ ] **Step 1: Failing test** in `src/shell/panes.test.ts`:

```ts
it("drops the first command once the terminal has started", () => {
  const p = spawnedTerminalParams({ kind: "terminal", run: "echo hi", title: "x" }, "/repo");
  expect(p).toEqual({ kind: "terminal", title: "x", cwd: "/repo", run: undefined });
  expect("run" in p && p.run).toBeFalsy();
});
```

- [ ] **Step 2:** `pnpm vitest run src/shell/panes.test.ts` → FAIL (`spawnedTerminalParams` not exported).
- [ ] **Step 3:** Add `run?: string` to the terminal variant (comment: typed once after spawn, never persisted) and implement `spawnedTerminalParams` (spread params, set `cwd`, set `run: undefined` — the explicit `undefined` is what makes dockview delete the key).
- [ ] **Step 4:** In `TerminalPane.tsx`, replace the `updateParameters({ ...params, kind: "terminal", cwd: info.cwd })` call with `updateParameters(spawnedTerminalParams(params, info.cwd))`; after `term.onData(...)`, `if (params.run) void api.termWrite(info.id, params.run + "\r");`.
- [ ] **Step 5:** `pnpm vitest run src/shell/panes.test.ts && pnpm tsc --noEmit` → PASS.
- [ ] **Step 6: Commit** `feat: terminal tabs can run a first command once`

### Task 2: "Sign in to GitHub" palette command

**Files:**
- Create: `src/github/signIn.ts`
- Create: `src/github/signIn.test.ts`
- Modify: `src/palette/commands.ts` (entry after `new-terminal`)

**Interfaces:**
- Consumes: terminal params `run` (Task 1); `openPane`, `shell.switchWorkspace`.
- Produces: `export const GITHUB_SIGN_IN: string` in `src/github/signIn.ts`; palette command id `github-sign-in`, label `Sign in to GitHub`.

- [ ] **Step 1: Failing test** `src/github/signIn.test.ts`:

```ts
import { GITHUB_SIGN_IN as s } from "./signIn";
it("runs under sh and stops early when gh is missing or login fails", () => {
  expect(s.startsWith("/bin/sh -c '")).toBe(true);
  expect(s.slice(12, -1)).not.toContain("'"); // no nested single quotes
  expect(s).toContain("command -v gh");
  expect(s).toContain("GitHub CLI not found. Install it with: brew install gh");
  expect(s).toMatch(/gh auth login --web --git-protocol https --hostname github\.com && gh auth setup-git \|\| exit 1/);
});
it("only fills an empty git name and email", () => {
  expect(s).toContain('[ -n "$(git config --global user.name)" ] || git config --global user.name');
  expect(s).toContain('[ -n "$(git config --global user.email)" ] || git config --global user.email');
  expect(s).toContain("@users.noreply.github.com");
});
```

- [ ] **Step 2:** `pnpm vitest run src/github/signIn.test.ts` → FAIL (module missing).
- [ ] **Step 3:** Write `GITHUB_SIGN_IN` as `/bin/sh -c '<script>'`, script lines joined with `; `:
  1. `if ! command -v gh >/dev/null; then echo "GitHub CLI not found. Install it with: brew install gh"; exit 0; fi`
  2. `gh auth login --web --git-protocol https --hostname github.com && gh auth setup-git || exit 1`
  3. name: `… || git config --global user.name "$(gh api user --jq .login)"`
  4. email: `… || git config --global user.email "$(gh api user --jq .id)+$(gh api user --jq .login)@users.noreply.github.com"`
  5. `echo "Signed in to GitHub."`
- [ ] **Step 4:** Add palette entry: `{ id: "github-sign-in", label: "Sign in to GitHub", run: () => { shell.switchWorkspace("code"); openPane("code", { kind: "terminal", run: GITHUB_SIGN_IN }); } }`.
- [ ] **Step 5:** `pnpm vitest run && pnpm tsc --noEmit` → PASS. Syntax-check the inner script: save it to a scratch file, `sh -n <file>` → no output.
- [ ] **Step 6: Commit** `feat: palette command to sign in to GitHub`

### Manual check (owner)

Palette → "Sign in to GitHub" → new Code terminal runs the script, browser opens GitHub's device page; after sign-in prints "Signed in to GitHub." Restart app → that tab does not rerun it.
