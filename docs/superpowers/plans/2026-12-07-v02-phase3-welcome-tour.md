# v0.2 Phase 3: Welcome note and first-run tour Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** On first launch, write and open a `Welcome.md` note, then show a 5-step tour; both can be replayed from the palette.

**Architecture:** One new Rust field (`onboarded` in `settings.json`) plus a `set_onboarded` command. Everything else is frontend in a new colocated folder `src/onboarding/`: the welcome text and opener (reusing the existing guarded `create_note` / `write_text` commands, so no new file-writing Rust code), the tour steps and their pure state logic, the `Tour` popover component, and a `firstLaunch` function that Shell calls once.

**Tech Stack:** Tauri 2 (Rust), React 19 + TypeScript, vitest (node env), cargo test.

**Spec:** `docs/superpowers/specs/2026-12-06-v02-settings-themes-onboarding-design.md` (sections "Welcome note", "First-run tour", "Privacy", phase 3).

## Global Constraints

- No network calls, capability or CSP changes. Everything is bundled.
- The welcome note is the only data-folder write, through the existing guarded commands `create_note` / `write_text` (PathGuard). Never overwrite an existing note.
- `onboarded` lives in `settings.json` (config dir). New field defaults so that **existing users (settings file already present) count as onboarded**; only a missing settings file means first launch.
- If the user deletes `Welcome.md`, it is never re-created on its own; only "Help: Open Welcome" re-writes it.
- Tour: 5 steps, in order: (1) workspaces ⌘1–⌘6 (Browser, Today, Code, Notes, Habits, Finance), (2) ⌘K palette, (3) sidebar ⌘B, (4) Code: editor + terminal (⌃`), (5) Settings and themes (⌘,).
- Each step has Next, Back, Skip. Esc skips. No dimmed overlay; the rest of the app stays usable. Only the target gets a subtle outline.
- Palette labels exactly: `Help: Open Welcome`, `Help: Start Tour`.
- Shortcut labels come from `keyFor(id)` in `src/shell/appActions.ts` (reads `src/actions.json`), never hand-typed, except dictation which comes from `getSettings().dictation_shortcut` (default `Alt+Space`, shown via `keyLabel`).
- UI: calm, compact, Raycast DESIGN.md (`.superpowers/design/`); neutral grey, no emoji, no boxed icon tiles; accent only for the target outline and the Next button.
- Commits: each < 5 files and type-checks alone (`pnpm tsc --noEmit`); conventional messages; one PR to `dev`.

## Review Focus

1. **A `Welcome.md` the user already has**: the opener must open it, not overwrite it. Test in Task 2.
2. **Tour target not on screen** (sidebar hidden, gear clipped): the popover shows centered near the top instead of crashing or sitting at 0,0. Test in Task 3 (`placeFor(null, …)`).
3. **Welcome write fails on first launch** (e.g. guard error): onboarding is still marked done and the tour still starts, so the app never retries every launch. Test in Task 4.
4. **Corrupt `settings.json`**: counts as an existing user (`onboarded = true`), no surprise note. Test in Task 1.
5. **Window resized or workspace switched mid-tour**: the popover re-anchors on resize and on each step change. Covered in Task 3's component (listens to `resize`); no unit test — check in the running app.

---

### Task 1: `onboarded` flag in settings

**Files:**
- Modify: `src-tauri/src/settings.rs` (struct, `Default`, `load_settings`, new `set_onboarded` command, tests)
- Modify: `src-tauri/src/lib.rs` (register `settings::set_onboarded` next to `settings::set_ai_command`)
- Modify: `src/lib/api.ts` (`Settings` type gains `onboarded: boolean`; `export const setOnboarded = () => invoke<void>("set_onboarded");`)

**Interfaces:**
- Produces: Rust `Settings.onboarded: bool`; command `set_onboarded()` sets it `true` and saves (same lock-then-`save_settings` shape as `set_ai_command`). TS `api.setOnboarded(): Promise<void>`, `Settings.onboarded`.

Rule: `Default` has `onboarded: true` (so a file without the key, or a corrupt file, reads as onboarded). `load_settings` sets `onboarded = false` only when the file does not exist (`!file.exists()`).

- [ ] **Step 1: Write failing tests in `settings.rs` `mod tests`**

```rust
#[test]
fn missing_file_is_first_launch() {
    let t = tempfile::tempdir().unwrap();
    assert!(!load_settings(&t.path().join("settings.json")).onboarded);
}

#[test]
fn existing_file_without_key_is_onboarded() {
    let t = tempfile::tempdir().unwrap();
    let f = t.path().join("settings.json");
    std::fs::write(&f, r#"{"ai_command":"claude"}"#).unwrap();
    assert!(load_settings(&f).onboarded);
}

#[test]
fn corrupt_file_is_onboarded() {
    let t = tempfile::tempdir().unwrap();
    let f = t.path().join("settings.json");
    std::fs::write(&f, b"not json").unwrap();
    assert!(load_settings(&f).onboarded);
}

#[test]
fn onboarded_round_trips() {
    let t = tempfile::tempdir().unwrap();
    let f = t.path().join("settings.json");
    save_settings(&f, &Settings { onboarded: true, ..Settings::default() }).unwrap();
    assert!(load_settings(&f).onboarded);
}
```

Update `load_missing_returns_default`: it now asserts `s == Settings { onboarded: false, ..Settings::default() }`.

- [ ] **Step 2: Run, expect compile failure** — `cd src-tauri && CARGO_TARGET_DIR=/Users/ganggang/coding_projects/big-app/src-tauri/target cargo test settings::` → error: no field `onboarded`.
- [ ] **Step 3: Implement** the field, default, load rule, `set_onboarded`, registration, and the two `api.ts` lines.
- [ ] **Step 4: Verify** — same cargo command: all `settings::` tests pass; `pnpm tsc --noEmit` clean.
- [ ] **Step 5: Commit** — `feat: onboarded flag in settings` (3 files).

---

### Task 2: Welcome note and "Help: Open Welcome"

**Files:**
- Create: `src/onboarding/welcome.ts`
- Create: `src/onboarding/welcome.test.ts`
- Modify: `src/palette/commands.ts` (new command after `settings-open`)

**Interfaces:**
- Consumes: `api.createNote(name): Promise<string>` (rejects with a message containing `already exists` when the note exists), `api.writeText(path, content)`, `api.listNotes(): Promise<NoteMeta[]>` (`rel` is relative to the notes folder, e.g. `Welcome.md`), `api.getSettings()`, `keyFor`, `keyLabel`.
- Produces: `welcomeText(dictationKey: string): string` (pure); `openWelcome(): Promise<string>` returns the note path after writing it if missing; it does **not** open a pane. Palette command `{ id: "help-welcome", label: "Help: Open Welcome" }` runs `openWelcome()` then `shell.switchWorkspace("notes"); openPane("notes", { kind: "editor", path })` (same as the existing today-note command).

Content (owner reviews wording in the PR; plain and short): a `# Welcome` heading; one line per workspace (Browser, Today, Code, Notes, Habits, Finance) with what it is; a shortcuts list built from `keyFor` for `palette`, `go-to-file`, `ws-1` … `ws-6` (shown as one line "⌘1–⌘6"), `sidebar`, `settings`, `toggle-terminal`, plus dictation from `dictationKey`; "Your data lives in `~/big-app-data` on this Mac"; the privacy promise: nothing personal leaves the Mac, AI that reads your notes runs on-device. End with "Replay the tour: ⌘K → Help: Start Tour."

- [ ] **Step 1: Write failing tests** (`vi.mock("../lib/api")`)

```ts
it("lists the key shortcuts from actions.json", () => {
  const t = welcomeText("⌥Space");
  for (const k of ["⌘K", "⌘P", "⌘1", "⌘6", "⌘B", "⌘,", "⌃`", "⌥Space"]) expect(t).toContain(k);
  expect(t).toContain("~/big-app-data");
});

it("writes the note when it is missing", async () => {
  api.createNote.mockResolvedValue("/n/Welcome.md");
  expect(await openWelcome()).toBe("/n/Welcome.md");
  expect(api.createNote).toHaveBeenCalledWith("Welcome");
  expect(api.writeText).toHaveBeenCalledWith("/n/Welcome.md", expect.stringContaining("# Welcome"));
});

it("opens an existing Welcome.md without overwriting it", async () => {
  api.createNote.mockRejectedValue("A note with this name already exists.");
  api.listNotes.mockResolvedValue([{ path: "/n/Welcome.md", rel: "Welcome.md", modified_ms: 0 }]);
  expect(await openWelcome()).toBe("/n/Welcome.md");
  expect(api.writeText).not.toHaveBeenCalled();
});

it("passes other errors through", async () => {
  api.createNote.mockRejectedValue("Path is outside the allowed folders");
  await expect(openWelcome()).rejects.toBe("Path is outside the allowed folders");
});
```

- [ ] **Step 2: Run, expect FAIL** — `pnpm vitest run src/onboarding` → cannot find module `./welcome`.
- [ ] **Step 3: Implement** `welcome.ts` and the palette command.
- [ ] **Step 4: Verify** — `pnpm vitest run src/onboarding src/palette` pass; `pnpm tsc --noEmit` clean.
- [ ] **Step 5: Commit** — `feat: welcome note and Help: Open Welcome` (3 files).

---

### Task 3: Tour steps, placement and popover

**Files:**
- Create: `src/onboarding/tour.ts` (steps + pure logic)
- Create: `src/onboarding/tour.test.ts`
- Create: `src/onboarding/Tour.tsx`
- Modify: `src/styles.css` (`.tour-pop`, `.tour-target` block at the end, own section header)

**Interfaces:**
- Produces:
  - `interface TourStep { title: string; body: string; anchor: string /* CSS selector */; workspace?: WorkspaceId }`
  - `TOUR_STEPS: TourStep[]` — 5 steps. Anchors: (1) `.workspace-tabs`, (2) `.workspace-tabs` (no palette button exists; text names ⌘K), (3) `.sidebar`, (4) `.workspace.active .dv-tabs-and-actions-container` with `workspace: "code"`, (5) `.workspace-settings`. Bodies use `keyFor`.
  - `placeFor(target: DOMRect | null, pop: { w: number; h: number }, view: { w: number; h: number }): { top: number; left: number }` — below the target with an 8px gap, left-aligned to it, clamped inside the view with 12px margin; flipped above when it would overflow the bottom; `null` → centered horizontally, `top: 64`.
  - `startTour(): void` — dispatches `window` event `"tour:start"`.
  - `<Tour />` — listens for `"tour:start"`, holds the step index (`null` = hidden). On each step: switch workspace if `step.workspace` (via `shell.switchWorkspace`), add class `tour-target` to `document.querySelector(anchor)` (remove from the previous), measure, place. Re-places on `resize`. Buttons: Back (hidden on step 1), Skip, Next ("Done" on step 5). Esc (keydown on window, capture: false) skips. Counter "2 of 5". Does not trap focus; no overlay element.

- [ ] **Step 1: Write failing tests**

```ts
const view = { w: 1000, h: 800 }, pop = { w: 300, h: 120 };
const rect = (x: number, y: number, w: number, h: number) => ({ x, y, left: x, top: y, width: w, height: h, right: x + w, bottom: y + h }) as DOMRect;

it("has the five steps in spec order", () => {
  expect(TOUR_STEPS.map((s) => s.anchor)).toEqual([
    ".workspace-tabs", ".workspace-tabs", ".sidebar",
    ".workspace.active .dv-tabs-and-actions-container", ".workspace-settings",
  ]);
  expect(TOUR_STEPS[3].workspace).toBe("code");
  expect(TOUR_STEPS[4].body).toContain("⌘,");
});
it("places below the target", () => expect(placeFor(rect(100, 10, 200, 40), pop, view)).toEqual({ top: 58, left: 100 }));
it("clamps at the right edge", () => expect(placeFor(rect(900, 10, 40, 40), pop, view).left).toBe(688));
it("flips above near the bottom", () => expect(placeFor(rect(100, 740, 200, 40), pop, view).top).toBe(612));
it("centers when the target is missing", () => expect(placeFor(null, pop, view)).toEqual({ top: 64, left: 350 }));
```

- [ ] **Step 2: Run, expect FAIL** — `pnpm vitest run src/onboarding/tour.test.ts`.
- [ ] **Step 3: Implement** `tour.ts`, `Tour.tsx`, CSS. Popover: `--popover` background, `--border-strong` hairline, `--radius-xl`, 300px wide, 13px text, title 600; Next uses `--accent` / `--on-accent`; Back/Skip are plain text buttons in `--muted`. `.tour-target { outline: 2px solid var(--accent-line); outline-offset: 2px; border-radius: var(--radius); }`.
- [ ] **Step 4: Verify** — tests pass; `pnpm tsc --noEmit` clean.
- [ ] **Step 5: Commit** — `feat: five-step tour popover` (4 files).

---

### Task 4: First launch and "Help: Start Tour"

**Files:**
- Create: `src/onboarding/firstLaunch.ts`
- Create: `src/onboarding/firstLaunch.test.ts`
- Modify: `src/shell/Shell.tsx` (render `<Tour />` next to `<Palette>`; on mount call `firstLaunch` with real deps)
- Modify: `src/palette/commands.ts` (`{ id: "help-tour", label: "Help: Start Tour", run: startTour }`)

**Interfaces:**
- Consumes: `api.getSettings`, `api.setOnboarded`, `openWelcome` (Task 2), `startTour` (Task 3), `openPane`, `shell.switchWorkspace`.
- Produces: `firstLaunch(d: { onboarded: () => Promise<boolean>; openWelcome: () => Promise<void>; markDone: () => Promise<void>; startTour: () => void }): Promise<void>` — if already onboarded, does nothing. Otherwise tries `openWelcome` (errors swallowed and logged with `console.error`), then always `markDone`, then `startTour`. In Shell, `openWelcome` dep = write + open the pane in Notes (same as the palette command).

- [ ] **Step 1: Write failing tests**

```ts
it("does nothing for an onboarded user", async () => { /* onboarded → true; expect no other dep called */ });
it("opens welcome, marks done, then starts the tour, in that order", async () => { /* record call order: ["welcome","done","tour"] */ });
it("still marks done and starts the tour when the welcome write fails", async () => { /* openWelcome rejects; expect ["done","tour"] called */ });
```

- [ ] **Step 2: Run, expect FAIL**.
- [ ] **Step 3: Implement** `firstLaunch.ts`, the Shell wiring (a `useEffect` with `[]` deps; guard against React StrictMode double-run with a module-level `let ran = false`), and the palette command.
- [ ] **Step 4: Verify** — `pnpm vitest run` all pass; `pnpm tsc --noEmit` clean; run the app with a temporary empty config dir is not possible without touching the real one, so verify by: palette → "Help: Start Tour" walks all 5 steps (Next/Back/Skip/Esc), "Help: Open Welcome" opens the note. Owner screenshots the popover.
- [ ] **Step 5: Commit** — `feat: first-launch welcome and Help: Start Tour` (4 files).

---

After Task 4: whole-branch review, then PR `feat: welcome note and first-run tour (v0.2 phase 3)` to `dev`. The PR explains the one data-folder write (Task 2 reuses `create_note`, which refuses existing files and paths outside the notes folder; its existing tests in `notes.rs` cover that) and the `onboarded` default rule line by line.
