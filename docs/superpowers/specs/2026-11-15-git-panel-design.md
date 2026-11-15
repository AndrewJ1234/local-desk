# Git Panel: History, Push Status, Ignored Files

**Date:** 2026-11-15
**Conforms to:** `2026-11-05-vision-design.md` (Code workspace replaces the coding apps; §6 privacy: no new network path).
**Approved mockup:** option **B** in `.superpowers/brainstorm/24608-1794781361/content/git-panel.html` (owner: "i like b more", 2026-11-15).

## 1. Intent

The owner codes in the app and still opens VS Code to see git: the commit graph, what is not pushed yet, and which files git ignores. VS Code's graph is hard to read for them: too many words, and confusing when several branches merge together. They want the same information in the Code workspace, calmer.

Owner decisions (2026-11-15):
- **Local only.** Everything comes from the project's own git data on disk. No GitHub calls; the PR a branch merges into is not shown (it exists only on GitHub).
- **Only seeing, for now.** No commit, stage, push, pull or fetch from the app.
- **Read git with the `git` program** (run from Rust), not a git library.
- **History = option B:** calm lanes.
- Approved without changes ("continue on it"): the assistant's proposals in §2 marked *(assistant's call)*.

Done when the owner opens a project, clicks the git icon, and without reading much can tell: which branch they are on, how many commits wait to be pushed and to which remote branch, and the recent history with merges readable; and the file tree shows ignored files faded.

## 2. Goals, non-goals, anti-goals

**Goals**
1. **Git icon** in the icon bar under Files and Search opens the **Git panel** in the sidebar (same click rules as the other two: `iconBarClick`). **Code workspace only**: Notes keeps Files and Search, and its panel state can never hold `"git"`. *(assistant's call: the panel reads the code project; git on the notes data folder is out of scope and would need its own privacy review.)*
2. **Header:** "Git" and the current branch name (or "detached at abc1234").
3. **Push box:**
   - "↑ N to push" and "→ origin/feat/x" (the branch's upstream). N = commits on HEAD not on the upstream.
   - "↓ M behind" when the upstream has commits HEAD lacks, as known from the owner's last fetch. *(assistant's call)*
   - "Up to date" when N = M = 0.
   - No upstream: "Not on GitHub yet · K commits on this branch", K = commits not on the default branch (see §3). *(assistant's call)*
4. **History (option B):**
   - The newest 200 commits reachable from HEAD, newest first, one row each: lane drawing, subject, age ("2m", "3h", "2d").
   - **Subject without the conventional prefix** (`feat:`, `fix(scope):`, …). *(assistant's call)*
   - **HEAD's first-parent line is always the left lane**, solid grey. Commits from merged branches draw in a second lane, fainter (dimmer line and dot, muted text).
   - **At most two lanes.** When more branches are open at once, the extra ones share the second lane. *(assistant's call)*
   - **Hollow dot** = not on the upstream yet (to push). Filled dot = pushed. Merge commits: a ring.
   - No authors, no branch labels, no colors besides greys.
   - **Hover** a row: tooltip with full subject, short hash, author, date. *(assistant's call)*
5. **Worktrees:** a small "Worktrees" list under the push box, only when the repo has more than one; the current one in bold; each row shows the folder name and its branch. *(assistant's call)*
6. **Ignored files fade in the Code file tree:** name and badge at reduced opacity; they keep their place.
7. **Refresh:** the panel and the faded state update when files change (the existing `fs://changed` watcher), and when the panel is opened. *(assistant's call)*
8. **Not a repo / no git installed:** one faint line ("Not a git repository" / "Git is not installed").

**Non-goals (later, if asked)**
- Commit, stage, discard, push, pull, fetch, branch switch, stash.
- The PR a branch merges into; anything from GitHub.
- Diffs or a per-file changes list; blame; search in history.
- Several projects at once (separate backlog idea).

**Anti-goals**
- Any network request. The app never runs a git command that can contact a remote.
- Any command that changes the repo or its files (including `.git/index` lock churn).
- Freezing the UI on a big repo.

## 3. How it works

### Rust: new `src-tauri/src/git.rs` (privacy-critical: runs an outside program)
- Runs a real git binary with `current_dir` = the project folder from settings. No shell; arguments as a fixed array. **Never runs the `/usr/bin/git` stub**: on a Mac without the Command Line Tools it opens the system install dialog, which would pop up on every refresh. The binary is the first that exists of `/opt/homebrew/bin/git`, `/usr/local/bin/git`, `/Library/Developer/CommandLineTools/usr/bin/git`, `/Applications/Xcode.app/Contents/Developer/usr/bin/git`; none → "Git is not installed". *(assistant's call: a file-exists check, so no second outside program.)*
- **Fixed allow-list of subcommands**, as constants in this file only: `rev-parse`, `symbolic-ref`, `rev-list`, `log`, `for-each-ref`, `worktree list`, `check-ignore`, `ls-files` (for ignored listing). No other git subcommand appears in code.
- Every call gets: `GIT_TERMINAL_PROMPT=0`, `GIT_OPTIONAL_LOCKS=0`, `-c core.fsmonitor=false`, `--no-pager`; stdin closed; a 5 s timeout (kill on timeout); output size limit.
- **Default branch** (for "commits on this branch" with no upstream): `refs/remotes/origin/HEAD` if set, else the first that exists of `origin/dev`, `origin/main`, `origin/master`, `main`, `master`.
- Commands (main window only, async / off the main thread):
  - `git_status() -> GitStatus | null` — branch, upstream, ahead, behind, on-branch count when no upstream, worktrees. `null` when not a repo.
  - `git_log(limit) -> Commit[]` — `{ hash, parents: string[], subject, author, time (unix s), pushed: bool }`, limit capped at 200. `pushed` = reachable from the upstream (no upstream → false for commits not on the default branch).
  - `git_ignored(dir) -> string[]` — names in `dir` (one level, the tree's lazy listing) that git ignores. `dir` must be inside the project folder.
- Paths from the UI are validated: inside the project folder after canonicalising.

### Lane layout: TypeScript, pure (`src/git/lanes.ts`)
- Input: the commit list (newest first, with parents). Output per row: which lane the dot is in (0 or 1), and which line segments to draw (straight, branch-out, merge-in) for a 2-lane SVG cell.
- Lane 0 = HEAD's first-parent chain. Any other commit = lane 1. Merge commits draw a curve into lane 1; the merged branch's fork point draws a curve back.
- Fully unit-tested on small hand-built histories (straight line, one merge, two overlapping merges, octopus merge, root commit).

### UI
- `src/sidebars/GitSidebar.tsx`: header, push box, worktrees, history list (rows `26px`, SVG lane cell 30px wide). App look: neutral greys, `--text` / `--muted` / `--faint`, no accent color, tabular numbers for ages.
- `IconBar` takes its icon list from the workspace: Code = Files, Search, Git; Notes = Files, Search (small change in `IconBar.tsx` / `Shell.tsx`, which share one icon bar today). `SidebarPanel` gains `"git"`, and the Notes panel state type excludes it.
- `CodeSidebar` fetches `git_ignored` per listed folder and adds a `.tree-row.ignored` class (opacity ≈ 0.45).

## 4. Tests (evidence)
- Rust: argument builders produce only allow-listed subcommands; parsing `log` / `rev-list --left-right --count` / `worktree list --porcelain` / `for-each-ref` sample output; prefix-stripping of subjects; path outside the project rejected; integration test on a temp repo made with `git init` + commits (ahead/behind against a local "remote" bare repo — no network).
- **Privacy test (`tests/privacy_config.rs`):** only `git.rs` may spawn `git`; every git subcommand string in `git.rs` is in the allow-list; the allow-list contains none of `fetch`, `pull`, `push`, `clone`, `remote`, `ls-remote`, `submodule`, `commit`, `checkout`, `switch`, `reset`, `gc`. New commands are granted to the main window only.
- TS: `lanes.test.ts` as above; subject prefix stripping; age formatting (reuse Today's `age` if it fits).
- Owner hand check in `pnpm tauri dev` on this repo (it has merges, worktrees and unpushed commits).

## 5. Approaches considered
**Reading git**
1. **`git` program from Rust, read-only allow-list** — picked by the owner. No new dependency, same answers as the terminal (worktrees included).
2. `git2` (libgit2) — dropped: C library to build and keep current; weaker worktree support.
3. `gix` — dropped: very large dependency tree.

**History view** (mockups A, B, C)
- A: one line with merges folded into rows. B: calm two-lane graph — **picked**. C: groups (not pushed / not in dev / in dev), no graph.

**PR target**
- A: local only (upstream branch) — **picked**. B: ask GitHub — dropped: would need a new network exception and a token.

## 6. Privacy
No rule change. Git runs locally on the owner's project, which is not in the data folder. No network: the allow-list excludes every subcommand that can reach a remote, and `GIT_TERMINAL_PROMPT=0` stops credential prompts. The only new outside program is `git`, and only `git.rs` may start it (enforced by the privacy test).

## 7. Left to the builder
- Exact git arguments and output formats (use `-z` / `%x00` separators), the default-branch fallback order details, the age wording, the branch icon path, row spacing within the app's scale, how the second lane's "fainter" is expressed (opacity vs `--faint`).
- Whether `git_ignored` uses `check-ignore --stdin` or `ls-files --others --ignored --exclude-standard --directory` per folder.
- Phase split for PRs (suggested: 1 Rust `git.rs` + privacy test; 2 lanes.ts + Git panel; 3 ignored files in the tree).
