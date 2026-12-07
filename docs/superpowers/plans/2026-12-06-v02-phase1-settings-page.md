# v0.2 Phase 1: Settings Page Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Settings tab, opened with ⌘, or "Settings: Open", showing every setting that today is only reachable through ⌘K or the tray.

**Architecture:** A new dockview pane kind `settings`, registered like `newtab`, holds a two-column view: a section list on the left and the active section's controls on the right. Each control saves through the existing Tauri commands and shows the Rust error inline. The only new backend piece is a `set_launch_at_login` command, which shares its logic with the tray toggle.

**Tech Stack:** React 19 + TypeScript, dockview-react, Vitest; Rust/Tauri 2 (`tauri_plugin_autostart`). pnpm.

**Spec:** `docs/superpowers/specs/2026-12-06-v02-settings-themes-onboarding-design.md` ("Settings page" section; phase 1).

## Global Constraints
- Branch `feat/settings-page` off `dev`; one PR to `dev`.
- Every commit touches fewer than 5 files and type-checks alone (`pnpm exec tsc --noEmit`; `cargo check` for Rust).
- No new dependencies. No new stored settings fields. No network, capability or CSP changes.
- Shortcut: `CmdOrCtrl+,`, action id `settings`, label `Settings`, added to `src/actions.json`.
- Palette command id `settings-open`, label `Settings: Open`. The existing ⌘K setting commands stay.
- Sections, in this order, with these labels: General, Shortcuts, Journal, Screen time, Weather, Theme.
- Look: follow `.superpowers/design/raycast-DESIGN.md` (app parts) and `apple-DESIGN.md` (type). Calm and compact, neutral grey selection (no blue fills), no emoji, no boxed icon tiles. Reuse existing CSS tokens from `src/styles.css`; no hard-coded colors.
- Errors show inline under the field, never `window.alert`.

## Review Focus
1. An invalid value (a shortcut like `Foo+K`, an empty or multi-line AI command, nudge time `25:00`) shows the Rust error under the field and saves nothing. Tested in Task 3 (`saveField`).
2. Pressing ⌘, twice, or pressing it from Today or Browser, gives exactly one Settings tab, in Code if Code is active, otherwise in Notes. Tested in Tasks 2 and 4.
3. Changing a setting through ⌘K while the Settings tab is open must not leave stale values there. The tab reloads on `settings-changed`, and the palette's setting commands emit it. Tested in Task 4.
4. When launch at login fails (the OS refuses), the toggle stays at its old value and shows the error; the tray check stays in step. Tested in Task 1 (Rust) and Task 3 (toggle uses `saveField`).
5. A layout saved with a Settings tab in it reopens after restart without a blank pane. Covered by registering `settings` in `COMPONENTS` (Task 3); checked by hand in Task 6.

---

### Task 1: `set_launch_at_login` command

**Files:**
- Modify: `src-tauri/src/tray.rs` (split `toggle_launch` into a shared setter; keep the tray `CheckMenuItem` handle so it can be updated)
- Modify: `src-tauri/src/lib.rs` (register the command)
- Modify: `src/lib/api.ts` (TS wrapper)

**Interfaces:**
- Produces: Rust `#[tauri::command] pub fn set_launch_at_login(app: AppHandle, enabled: bool) -> Result<(), String>`; TS `export const setLaunchAtLogin = (enabled: boolean) => invoke<void>("set_launch_at_login", { enabled })`.

- [ ] **Step 1: Refactor.** In `tray.rs`, add `fn apply_launch(app: &AppHandle, enabled: bool) -> Result<(), String>`. It calls autolaunch enable or disable (on error, return it unchanged), then saves `launch_at_login` with `save_settings`, then sets the tray check item to `enabled`. Keep the item in a `static LAUNCH_ITEM: OnceLock<CheckMenuItem<Wry>>` set in `build`. `toggle_launch` becomes `let _ = apply_launch(app, !current);`, which also puts the tray check back to its old value when autolaunch fails.
- [ ] **Step 2: Add the command** `set_launch_at_login` calling `apply_launch`; register it in `lib.rs` next to `settings::set_ai_command`.
- [ ] **Step 3: Add the TS wrapper** in `api.ts` next to `setAiCommand`.
- [ ] **Step 4: Verify.** Run `cargo check --manifest-path src-tauri/Cargo.toml && cargo test --manifest-path src-tauri/Cargo.toml && pnpm exec tsc --noEmit`. Expected: all pass. (`apply_launch` needs a running app, so it has no unit test. Phase check in Task 6.)
- [ ] **Step 5: Commit** `feat: set launch at login from the UI` (3 files).

### Task 2: `settings` pane kind with one tab per workspace

**Files:**
- Modify: `src/shell/panes.ts`
- Test: `src/shell/panes.test.ts`

**Interfaces:**
- Produces: `PaneParams` gains `| { kind: "settings" }`. `paneTitle` returns `"Settings"`. `openPane(ws, { kind: "settings" })` focuses an existing settings panel in `ws` instead of adding a second one.

- [ ] **Step 1: Write the failing tests** in `panes.test.ts`, `describe("openPane")`:

```ts
it("opens settings titled Settings", () => {
  const added: Array<{ title: string; component: string }> = [];
  registerWorkspaceApi("notes", { panels: [], addPanel: (o: { title: string; component: string }) => void added.push(o) } as unknown as DockviewApi);
  openPane("notes", { kind: "settings" });
  expect(added).toEqual([expect.objectContaining({ component: "settings", title: "Settings" })]);
});
it("focuses the open settings tab instead of adding another", () => {
  const setActive = vi.fn();
  const addPanel = vi.fn();
  registerWorkspaceApi("code", { panels: [{ params: { kind: "settings" }, api: { setActive } }], addPanel } as unknown as DockviewApi);
  openPane("code", { kind: "settings" });
  expect(setActive).toHaveBeenCalledOnce();
  expect(addPanel).not.toHaveBeenCalled();
});
```

- [ ] **Step 2: Run** `pnpm test src/shell/panes.test.ts`. Expected: both FAIL (type error or no "Settings" title).
- [ ] **Step 3: Implement** in `panes.ts`. Add the union member, the `paneTitle` case, and, in `openPane`, an early "find existing `kind === "settings"` panel → `setActive()` → return".
- [ ] **Step 4: Run** `pnpm test src/shell/panes.test.ts && pnpm exec tsc --noEmit`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: settings pane kind, one per workspace` (2 files).

### Task 3: Settings pane: layout, General section, field helper

**Files:**
- Create: `src/settings/field.ts`, `src/settings/field.test.ts`
- Create: `src/settings/SettingsPane.tsx` (layout, section list, General section, shared row components; CSS in the same file's sibling `settings.css` only if the existing styles can't be reused. If added, it is the 5th file, so move the General section into Task 4 instead.)
- Modify: `src/shell/Shell.tsx` (`COMPONENTS.settings = SettingsPane`)

**Interfaces:**
- Consumes: `api.getSettings`, `api.setAiCommand`, `api.setLaunchAtLogin` (Task 1), `api.errorText`, `shell.openProject` via `openProjectFolder` from `src/shell/actions.ts`, `on("settings-changed")` from `src/lib/events.ts`.
- Produces:
  - `export type SectionId = "general" | "shortcuts" | "journal" | "screen" | "weather" | "theme"`
  - `export const SECTIONS: ReadonlyArray<{ id: SectionId; label: string }>` (labels and order from Global Constraints) in `field.ts`.
  - `export async function saveField<T>(next: T, current: T, save: (v: T) => Promise<unknown>): Promise<string | null>`: returns `null` when saved or unchanged (strings compared after `trim()`), else the error text (`api.errorText(e)`).
  - `SettingsPane` loads settings on mount and on `settings-changed`. The left list selects the section (state, default `general`). Sections not built yet render nothing until Tasks 4–5.

- [ ] **Step 1: Write the failing tests** in `field.test.ts` (mock `../lib/api` → `errorText: (e) => String(e)`):

```ts
it("skips unchanged values", async () => {
  const save = vi.fn();
  expect(await saveField(" claude ", "claude", save)).toBeNull();
  expect(save).not.toHaveBeenCalled();
});
it("saves a changed value", async () => {
  const save = vi.fn(async () => {});
  expect(await saveField("codex", "claude", save)).toBeNull();
  expect(save).toHaveBeenCalledWith("codex");
});
it("returns the error text and does not throw", async () => {
  expect(await saveField("25:00", "21:00", async () => { throw "bad time"; })).toBe("bad time");
});
it("lists the six sections in order", () => {
  expect(SECTIONS.map((s) => s.label)).toEqual(["General", "Shortcuts", "Journal", "Screen time", "Weather", "Theme"]);
});
```

- [ ] **Step 2: Run** `pnpm test src/settings/field.test.ts`. Expected: FAIL (module missing).
- [ ] **Step 3: Implement `field.ts`**, then `SettingsPane.tsx`. General has three rows:
  - Project folder: shows the path, or "None", and a "Choose…" button calling `openProjectFolder`. A cancelled picker changes nothing.
  - Launch at login: a toggle that saves through `saveField`.
  - AI command: a text field that saves on Enter or blur through `saveField`, with the error shown inline under it.
  
  Then register the pane in `Shell.tsx` `COMPONENTS`.
- [ ] **Step 4: Run** `pnpm test && pnpm exec tsc --noEmit`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: settings pane with General section` (4 files).

### Task 4: Open it: ⌘, action, palette command, stale-value fix

**Files:**
- Modify: `src/actions.json` (add after `"palette"`: `{ "id": "settings", "label": "Settings", "key": "CmdOrCtrl+,", "menu": "view" }`)
- Modify: `src/shell/appActionHandlers.ts` + `src/shell/appActionHandlers.test.ts`
- Modify: `src/palette/commands.ts` (add `settings-open`; `changeAiCommand`, `changeCaptureShortcut` and `setNudge` emit `settings-changed` on success, like `changeDictationShortcut` already does)
- Note: `src/shell/appActions.test.ts` asserts `lists 20 actions`. Change it to 21 in a follow-up commit `test: count the settings action` (1 file).

**Interfaces:**
- Produces: `export function settingsWorkspace(active: WorkspaceId): "code" | "notes"` in `appActionHandlers.ts` (`"code"` when active is code, else `"notes"`). Handler `settings`: `const ws = settingsWorkspace(ctx.activeWorkspace()); ctx.switchTo(ws); openPane(ws, { kind: "settings" })`. The palette command reuses `settingsWorkspace` with `shell.activeWorkspace()` / `shell.switchWorkspace`.

- [ ] **Step 1: Write the failing tests** in `appActionHandlers.test.ts`:

```ts
it("settings opens in Code when Code is active", () => {
  const { ctx, h } = setup("code");
  h["settings"]();
  expect(ctx.switchTo).toHaveBeenCalledWith("code");
  expect(openPane).toHaveBeenCalledWith("code", { kind: "settings" });
});
it("settings opens in Notes from Today or Browser", () => {
  for (const ws of ["today", "browser"] as const) {
    vi.clearAllMocks();
    const { ctx, h } = setup(ws);
    h["settings"]();
    expect(ctx.switchTo).toHaveBeenCalledWith("notes");
    expect(openPane).toHaveBeenCalledWith("notes", { kind: "settings" });
  }
});
```

- [ ] **Step 2: Run** `pnpm test src/shell/appActionHandlers.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the actions.json entry, `settingsWorkspace`, the handler, the palette command and the three `emit("settings-changed")` calls.
- [ ] **Step 4: Run** `pnpm test && pnpm exec tsc --noEmit && cargo check --manifest-path src-tauri/Cargo.toml`. Expected: only `appActions.test.ts › lists 20 actions` fails. Then make the count fix and run again: all PASS. (`cargo check` re-validates actions.json through `build.rs`.)
- [ ] **Step 5: Commit** `feat: open Settings with ⌘, and the palette` (4 files), then `test: count the settings action` (1 file).

### Task 5: Shortcuts, Journal, Screen time, Weather and Theme sections

**Files:**
- Create: `src/settings/sections.tsx` (the five sections; reuses the row components and `saveField` from Task 3)
- Modify: `src/settings/SettingsPane.tsx` (render them)
- Modify: `src/lib/api.ts` (`Settings` gains `weather_cities: City[]`, which Rust already sends)
- Modify: `src/lib/events.ts` (add `"weather-edit" // open the weather sheet on Today`) and `src/today/WeatherCard.tsx` (`on("weather-edit", () => setOpen(true))`). That makes 5 files, so commit `events.ts` + `WeatherCard.tsx` first as `feat: event to open the weather sheet`.

**Interfaces:**
- Consumes: `api.setCaptureShortcut`, `api.setDictationShortcut` (then `emit("settings-changed")`), `api.setNudge(enabled, time)`, `api.screenPause(on)` (then `emit("habits-changed")`), `loadTheme`/`setTheme` from `src/theme/theme.ts`.
- Produces, per section:
  - **Shortcuts:** capture and dictation text fields (save on Enter or blur, error inline).
  - **Journal:** nudge toggle, plus a time field (`HH:MM`) that saves with the current enabled state.
  - **Screen time:** "Pause recording" toggle.
  - **Weather:** the city labels as a plain list (or "No cities"), and an "Edit cities…" button that switches to Today and emits `weather-edit`.
  - **Theme:** Dark / Pink choice using `setTheme` (phase 2 replaces this section).

- [ ] **Step 1: Write the failing test** in `field.test.ts`, the one rule this task adds:

```ts
it("keeps the nudge enabled flag when only the time changes", async () => {
  const setNudge = vi.fn(async () => {});
  await saveNudgeTime("22:30", { nudge_enabled: false, nudge_time: "21:00" }, setNudge);
  expect(setNudge).toHaveBeenCalledWith(false, "22:30");
});
```

with `export function saveNudgeTime(time: string, s: Pick<Settings, "nudge_enabled" | "nudge_time">, setNudge: (on: boolean, t: string) => Promise<void>): Promise<string | null>` in `field.ts`, built on `saveField`.
- [ ] **Step 2: Run** `pnpm test src/settings/field.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `saveNudgeTime`, the event and the WeatherCard listener (first commit), then `sections.tsx`, `SettingsPane.tsx` and `api.ts`.
- [ ] **Step 4: Run** `pnpm test && pnpm exec tsc --noEmit`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: settings sections for shortcuts, journal, screen time, weather, theme`.

### Task 6: Check in the running app, then PR

- [ ] **Step 1:** Run `pnpm tauri dev`. Check by hand:
  - ⌘, opens Settings, and pressing it again doesn't add a second tab.
  - From Today, ⌘, opens Settings in Notes.
  - Each field saves.
  - `25:00` and `Foo+K` show inline errors.
  - Launch at login toggles, and the tray check follows.
  - Restarting the app with the tab open brings it back.
- [ ] **Step 2:** Ask the owner for a screenshot of the Settings tab (no screen capture by the agent). Put it in the PR.
- [ ] **Step 3:** Run `git fetch && git merge origin/dev`, push, open the PR to `dev`, then confirm `gh pr view --json mergeable` is `MERGEABLE`.
