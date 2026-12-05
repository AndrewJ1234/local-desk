# GitHub status bar item (part B) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Status bar shows `GitHub: <login>` or `Sign in to GitHub`; clicking either runs the part A sign-in terminal.

**Architecture:** New Rust module `github.rs` reads the login from `gh`'s `hosts.yml` (file read only: no process, no network, token never returned). One Tauri command `github_login`. Frontend `GitHubStatus` button in the status bar, refreshed on window focus via the existing `useRefresh`.

**Tech Stack:** Rust/Tauri 2, React/TS, vitest, cargo test.

**Spec:** `docs/superpowers/specs/2026-12-03-github-sign-in-design.md` (part B).

## Global Constraints

- `github.rs` starts no process and makes no network call; it returns only the login, never the token (privacy-critical; test-enforced).
- Path: `$GH_CONFIG_DIR/hosts.yml`, else `$HOME/.config/gh/hosts.yml`.
- Labels exactly: `GitHub: <login>` / `Sign in to GitHub`.
- No new dependencies (no YAML crate: line scan).
- Each commit < 5 files and type-checks alone. Rust needs the Xcode license accepted to build/test.

## Review Focus

- hosts.yml with several hosts (e.g. GitHub Enterprise listed before github.com) → login of `github.com` only (Task 1 test).
- File missing / unreadable / no `user:` → `None`, never an error dialog (Task 1 test).
- hosts.yml still holding `oauth_token` (older gh, no keyring) → token never returned (Task 1 test).
- Signed out in a terminal (`gh auth logout`) → label flips on next window focus (refresh on focus; manual check).
- Status bar in every workspace, not just Code (Task 3).

---

### Task 1: Rust reads the GitHub login

**Files:**
- Create: `src-tauri/src/github.rs`
- Modify: `src-tauri/src/lib.rs` (`pub mod github;` only)

**Interfaces:**
- Produces: `pub fn login_from_hosts(text: &str) -> Option<String>`; `fn hosts_path() -> Option<PathBuf>`; `#[tauri::command] pub fn github_login() -> Option<String>` (reads file; any error → `None`).

- [ ] **Step 1: Failing tests** (`#[cfg(test)] mod tests` in `github.rs`):

```rust
#[test] fn reads_github_com_user() {
    let t = "github.com:\n    git_protocol: https\n    users:\n        octo:\n    user: octo\n";
    assert_eq!(login_from_hosts(t), Some("octo".into()));
}
#[test] fn ignores_other_hosts() {
    let t = "ghe.corp.com:\n    user: work\ngithub.com:\n    user: octo\n";
    assert_eq!(login_from_hosts(t), Some("octo".into()));
    assert_eq!(login_from_hosts("ghe.corp.com:\n    user: work\n"), None);
}
#[test] fn none_when_missing_or_empty() {
    assert_eq!(login_from_hosts(""), None);
    assert_eq!(login_from_hosts("github.com:\n    git_protocol: https\n"), None);
    assert_eq!(login_from_hosts("github.com:\n    user: \n"), None);
}
#[test] fn never_returns_the_token() {
    let t = "github.com:\n    oauth_token: gho_secret\n    user: octo\n";
    assert_eq!(login_from_hosts(t), Some("octo".into()));
}
```

- [ ] **Step 2:** `cd src-tauri && cargo test --lib github` → FAIL (not defined).
- [ ] **Step 3:** Implement. Line scan: a non-indented line ending in `:` starts a host block; inside the `github.com:` block, the line whose trimmed form starts with `user:` (exactly 4-space indent level of host keys — i.e. first-level key, not the nested `users:` map) gives the value, trimmed, `None` if empty. Module doc comment states the privacy rules.
- [ ] **Step 4:** `cargo test --lib github` → 4 passed.
- [ ] **Step 5: Commit** `feat: read the GitHub login from gh's config`

### Task 2: Register `github_login` and lock its privacy rules

**Files:**
- Modify: `src-tauri/src/lib.rs` (add `github::github_login` to `generate_handler!`)
- Modify: `src-tauri/build.rs` (`"github_login"` in `COMMANDS`)
- Modify: `src-tauri/capabilities/main.json` + `MAIN_PERMS` in `src-tauri/tests/privacy_config.rs` (`"allow-github-login"` with a comment: reads the GitHub login name from gh's config; no token, no network)
- Test: `src-tauri/tests/privacy_config.rs`

**Interfaces:**
- Consumes: `github::github_login` (Task 1).
- Produces: Tauri command `github_login` returning `string | null`.

- [ ] **Step 1: Failing test** in `privacy_config.rs`:

```rust
/// The GitHub status reader only reads a file: no process, no network, no token.
#[test]
fn github_module_reads_login_only() {
    let src = read("src/github.rs");
    for banned in ["Command::", "ureq", "TcpStream", "oauth_token\")", "keyring"] {
        assert!(!src.contains(banned), "github.rs must not use {banned}");
    }
}
```
Plus add `"allow-github-login"` to `MAIN_PERMS` first so `main_window_capability_is_exact` fails.

- [ ] **Step 2:** `cargo test --test privacy_config` → FAIL (`main_window_capability_is_exact`).
- [ ] **Step 3:** Register command in `lib.rs`, `build.rs`, `capabilities/main.json`.
- [ ] **Step 4:** `cargo test` → all pass.
- [ ] **Step 5: Commit** `feat: github_login command for the status bar`

### Task 3: Status bar item

**Files:**
- Modify: `src/github/signIn.ts` (add `signInToGitHub()`, `githubLabel()`)
- Modify: `src/github/signIn.test.ts`
- Create: `src/github/GitHubStatus.tsx`
- Modify: `src/lib/api.ts`, `src/palette/commands.ts`, `src/shell/Shell.tsx` (split into two commits if > 4 files: helpers+palette first, then UI)

**Interfaces:**
- Consumes: command `github_login`.
- Produces: `api.githubLogin(): Promise<string | null>`; `signInToGitHub(): void` (switch to Code, open terminal with `run: GITHUB_SIGN_IN`; palette `github-sign-in` now calls it); `githubLabel(login: string | null): string`.

- [ ] **Step 1: Failing test** in `signIn.test.ts`:

```ts
it("labels the status bar item", () => {
  expect(githubLabel("octo")).toBe("GitHub: octo");
  expect(githubLabel(null)).toBe("Sign in to GitHub");
});
```

- [ ] **Step 2:** `pnpm vitest run src/github` → FAIL.
- [ ] **Step 3:** Add `githubLabel`, `signInToGitHub`; palette entry uses `signInToGitHub`. `pnpm vitest run src/github src/palette && pnpm tsc --noEmit` → PASS. Commit `refactor: share the GitHub sign-in action`.
- [ ] **Step 4:** `GitHubStatus`: state `login`, `useRefresh(() => api.githubLogin().then(setLogin, () => setLogin(null)), 60_000)` (import from `src/today/Card.tsx`), renders `<button className="statusbar-text-btn" title="Sign in or switch GitHub account" onMouseDown={preventDefault} onClick={signInToGitHub}>{githubLabel(login)}</button>`. Place first in `.statusbar-right`, all workspaces. CSS: plain grey 12px text, hover like `.statusbar-mic:hover`. Render nothing until the first answer (no label flash).
- [ ] **Step 5:** `pnpm vitest run && pnpm tsc --noEmit` → PASS. Commit `feat: GitHub account in the status bar`.

### Manual check (owner)

Status bar shows `GitHub: AndrewJ1234`. In a terminal: `gh auth logout`, click back into the window → `Sign in to GitHub`; click it → sign-in tab opens.
