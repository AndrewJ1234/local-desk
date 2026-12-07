# Window state Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development.

**Goal:** main window reopens at its last size/position/maximized/fullscreen state.
**Spec:** docs/superpowers/specs/2026-12-07-window-state-design.md

## Global Constraints
- Dependency: `tauri-plugin-window-state = "2"` only; no JS package, no capability grant.
- Denylist window label `capture`. StateFlags: SIZE | POSITION | MAXIMIZED | FULLSCREEN.
- Commits < 5 files, each builds alone. Privacy tests stay green.

## Review Focus
- Saved position on an unplugged monitor → window opens on an existing screen.
- Main window hidden via close (hide-on-close) then app quit from tray → state still saved.
- Capture window keeps its fixed size and centering.

### Task 1: register the plugin + guard test
**Files:** Modify `src-tauri/Cargo.toml`, `src-tauri/Cargo.lock`, `src-tauri/src/lib.rs`; Test `src-tauri/tests/privacy_config.rs`.
- [ ] Step 1: add test `no_capability_grants_window_state` in privacy_config.rs: for every capability file, no permission starts with `window-state:`. (Passes now; guards the future.)
- [ ] Step 2: add dependency; in lib.rs register `tauri_plugin_window_state::Builder::default().with_state_flags(SIZE|POSITION|MAXIMIZED|FULLSCREEN).with_denylist(&["capture"]).build()`, with a one-line comment on what it stores and where.
- [ ] Step 3: run `cargo test` (all, incl. privacy_config dependency walk) → pass; `cargo build` → ok.
- [ ] Step 4: verify from plugin source (~/.cargo/registry) the save triggers and off-screen handling; write findings in report.
- [ ] Step 5: commit `feat: remember main window size and position`.
