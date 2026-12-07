# Command list (B) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rust command names are written in 3 places instead of 5. The capability files become the list that build.rs hands to Tauri.

**Architecture:**
- `build.rs` reads every `capabilities/*.json` file, collects the `allow-*` app grants, and turns them into `COMMANDS` (`allow-list-dir` → `list_dir`).
- The privacy test checks that the `generate_handler!` names and those grants are the same set.
- `MAIN_PERMS` pins only the non-app permissions.

**Tech Stack:** Rust, tauri-build 2, serde_json (already a build-dependency).

**Spec:** `docs/superpowers/specs/2026-12-06-app-actions-design.md` §B

## Global Constraints

- **Privacy-critical:** capabilities and privacy tests. The PR explains each changed line in plain language.
- No new dependencies. `Cargo.lock` stays unchanged.
- No grant changes. `main.json` and `capture.json` keep exactly the permissions they have today.
- Each commit has fewer than 5 files and type-checks alone. Run `rustfmt` on your own files only, never `cargo fmt`.
- Conventional commits ending in `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Owner decision (2026-12-06, "A"): delete the unused `set_launch_at_login` command. It is registered but no window is granted it and nothing in the UI calls it; the tray toggles launch-at-login in Rust (`tray.rs`).
- Ruling: `COMMANDS` is the union of `allow-*` grants across **all** capability files, not just `main.json`. `hide_capture` is granted only in `capture.json`. Cost if wrong: none; it is a superset.

## Review Focus

- A command that is registered but not granted anywhere must fail a test. Unlisted commands escape Tauri's per-window ACL.
- A grant with no registered command must fail the same test.
- Editing a capability file must re-run build.rs (`rerun-if-changed`), or `COMMANDS` goes stale.
- Non-app grants (`core:*`, `dialog:*`) in main.json are still pinned exactly.
- `CAPTURE_PERMS` stays exact. The capture window is minimal on purpose.

---

### Task 1: delete `set_launch_at_login`

**Files:** `src-tauri/src/capture_window.rs`, `src-tauri/src/lib.rs`, `src-tauri/build.rs`

- [ ] Remove the `#[tauri::command] set_launch_at_login` fn from `capture_window.rs`. Remove any import it leaves unused (likely `tauri_plugin_autostart::ManagerExt`; grep first). Change the module doc so it stops saying "and launch-at-login".
- [ ] Remove `capture_window::set_launch_at_login,` from `generate_handler!` in `lib.rs`, and `"set_launch_at_login"` from `COMMANDS` in `build.rs`.
- [ ] Run `cargo check` and `cargo test --lib`. Then `cargo test --test privacy_config`; it must still pass.
- [ ] Commit `refactor: drop unused set_launch_at_login command`.

### Task 2: build.rs derives COMMANDS; the test checks the exact set

**Files:** `src-tauri/build.rs`, `src-tauri/tests/privacy_config.rs`

**Interfaces:**
- `build.rs`: `fn granted_commands() -> Vec<String>`. It reads `capabilities/*.json`, takes each `permissions[]` string that starts with `allow-` (app grants have no `:`), strips `allow-`, and maps `-` to `_`. The result is sorted and deduped.
- `AppManifest::commands` takes `&'static [&'static str]`. Leak the Vec in the build script (`Vec::leak`, `String::leak`). This is fine because the build script exits right after.
- Print `cargo:rerun-if-changed=capabilities`. Keep the existing comment explaining why the list exists, and the `actions.json` check.

- [ ] Write the failing test first, in `privacy_config.rs`. Replace `every_registered_command_needs_a_permission` with `registered_commands_equal_granted_commands`. It parses the `generate_handler![...]` names from `src/lib.rs` (same parsing as today), collects `allow-*` grants from every capability file (same mapping as build.rs), and asserts the two sorted sets are equal. On failure, print both differences. Keep the assert that build.rs contains `AppManifest::new().commands(`.
- [ ] Remove the `allow-*` entries from `MAIN_PERMS`. Rename it `MAIN_NON_APP_PERMS`. `main_window_capability_is_exact` asserts that `permissions(&cap)` filtered to non-`allow-` entries equals it. Keep its comments, and keep the `webviews`, `windows` and `remote` asserts. Leave `CAPTURE_PERMS` and `capture_window_capability_is_minimal` unchanged.
- [ ] Run `cargo test --test privacy_config`. It passes, because the sets already match after Task 1.
- [ ] Prove the test catches drift, then revert. Add a fake `allow-nope` to main.json and confirm the new test fails, naming `nope`. Remove a name from `generate_handler!` and confirm it fails. Paste both outputs into the report.
- [ ] Implement `granted_commands()` in build.rs and delete the hand-written `COMMANDS` array. Run `cargo check`, `cargo test --lib` and `cargo test --test privacy_config`. Confirm `gen/schemas` or the ACL manifests are unchanged: `git status` should show only the 2 files.
- [ ] Commit `refactor: build.rs reads the command list from the capability files`.

### Task 3: merge, verify, PR

- [ ] `git fetch` and merge `origin/dev`. Run `pnpm exec tsc --noEmit`, `pnpm vitest run`, `cargo test` (all targets). Check `gh pr view --json mergeable` after creating the PR.
- [ ] PR to `dev`. Explain every changed line in build.rs and the privacy test in plain language. Include the two drift outputs as evidence.
