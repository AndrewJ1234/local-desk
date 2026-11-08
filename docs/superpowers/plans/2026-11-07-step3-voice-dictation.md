# Step 3 — Voice Dictation and the Daily Nudge Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Dictate into any text place in big-app with on-device Whisper, plus one daily notification that opens today's page ready to dictate.

**Architecture:** Rust owns the microphone, the Whisper model, the one network call (model download), and the nudge timer; it streams text events (`dictation://partial`, `dictation://final`) to the main window. The frontend decides *where* text goes from the element focused when dictation starts (CodeMirror view, xterm, text input, or the Today capture field) and shows a listening bar. Pure decision functions (stable/partial split, target routing, hold-vs-tap, nudge timing, host allowlist) carry the tests.

**Tech Stack:** Tauri 2, Rust (`whisper-rs` 0.16 with `metal`, `cpal` 0.18, `ureq` 3, `sha2` 0.11, `mac-notification-sys` 0.6), React/TS, CodeMirror 6, xterm.js, Vitest.

**Spec:** `docs/superpowers/specs/2026-11-07-step3-voice-dictation-design.md`

## Global Constraints

- Each commit touches **fewer than 5 files** (Cargo.lock and pnpm-lock count) and type-checks alone: `pnpm -s tsc --noEmit` and `cargo check --manifest-path src-tauri/Cargo.toml`. All tests green at every commit.
- Work on branch `feat/step3-dictation`. Conventional commits, each ending with the `Co-Authored-By` line.
- Justify every new crate in the commit body (why, size of its tree).
- Model: `ggml-small.en.bin`, URL `https://huggingface.co/ggerganov/whisper.cpp/resolve/5359861c739e955e79d9a303bcbc70fb988958b1/ggml-small.en.bin`, size `487614201` bytes, SHA-256 `c6138d6d58ecc8322097e0f987c32f1be8bb0a18532a3f88f734d1bbf9c41e5d`.
- Allowed download hosts: exactly `huggingface.co`, or any host ending in `.hf.co` (the HF CDN it redirects to, observed `us.aws.cdn.hf.co`). Every redirect is checked against this list before it is followed.
- Model stored at `<app_data_dir>/models/ggml-small.en.bin`; must not be inside `paths::data_dir()`.
- Audio: in memory only. Modules `dictation/audio.rs` and `dictation/transcribe.rs` contain no `std::fs`, `File`, or `write`-to-disk calls.
- Default dictation shortcut `Alt+Space`; tap/hold threshold `400` ms; auto-stop after `60` s of silence.
- Nudge default on, time `21:00`; text exactly: title `big-app`, body `Got 2 minutes? Tell me about your day.`
- Info.plist microphone text exactly: `big-app transcribes your voice on this Mac. Audio never leaves the Mac.`
- New commands are granted to the `main` capability only; `capture` capability unchanged.
- No release builds; dev only (`pnpm tauri dev`) for hand checks. No screen capture — ask the owner.

## Review Focus

1. **Microphone permission refused** → `dictation_start` returns a clear error ("Microphone access is off. Turn it on in System Settings → Privacy & Security → Microphone.") and the bar shows it; no silent hang. (Task 4 test on error mapping.)
2. **Target closes or loses its view mid-session** (pane closed) → remaining finals go to the Today capture field, nothing lost. (Task 6 test: `resolveTarget` with a detached editor returns `today`.)
3. **Dictated text containing newlines into the terminal** → newlines become spaces; never ends with `\r`/`\n`. (Task 6 test.)
4. **Download interrupted or cancelled** → `.part` file deleted, status back to `missing`, retry works. (Task 2 test.)
5. **⌥Space pressed while the palette or a dialog is open** → still works on the focused input; key repeat while holding does not restart or stop. (Task 6 `ptt` test for repeat events.)

---

### Task 1: Privacy test allows one HTTP crate, only in the model module

**Files:**
- Modify: `src-tauri/tests/privacy_config.rs` (replace `macos_build_has_no_http_crates`)

**Interfaces:** Produces the rule Task 2 must satisfy.

- [ ] **Step 1: Replace the test** with `macos_build_http_crates_only_in_model_module`:
  - From the same macOS dependency walk the old test uses, the set of HTTP crates found ⊆ `{"ureq"}` (other entries of `HTTP_CRATES` still forbidden).
  - Walk every `.rs` file under `src-tauri/src`; any file containing `ureq` must be `src/dictation/model.rs`.
- [ ] **Step 2: Run** `cargo test --manifest-path src-tauri/Cargo.toml --test privacy_config` → PASS (no `ureq` yet).
- [ ] **Step 3: Check the test can fail:** temporarily add the line `// ureq` to `src/lib.rs` → test FAILS; remove the line.
- [ ] **Step 4: Commit** `test: allow one HTTP crate, only in the model download module` — body explains the privacy change in plain words.

### Task 2: Model module — allowlist, verify, download, delete

**Files:**
- Create: `src-tauri/src/dictation/mod.rs` (`pub mod model;` for now), `src-tauri/src/dictation/model.rs`
- Modify: `src-tauri/Cargo.toml`, `Cargo.lock`, `src-tauri/src/lib.rs` (`pub mod dictation;`) — split into two commits if >4 files.

**Interfaces — Produces:**
- `pub fn host_allowed(url: &str) -> bool`
- `pub fn model_path(app_data: &Path) -> PathBuf`
- `pub enum ModelStatus { Missing, Ready, Downloading { done: u64, total: u64 } }` (serde, `tag = "state"`, lowercase)
- `pub fn verify(path: &Path) -> io::Result<bool>` (streaming SHA-256 vs constant)
- `pub fn download(app_data: &Path, cancel: &AtomicBool, progress: impl FnMut(u64, u64)) -> Result<PathBuf, ModelError>`: GET with redirects **disabled** in ureq, follow up to 5 `Location`s manually, each checked by `host_allowed`; generic user agent `big-app`; stream to `<path>.part`; verify; rename. On any error or cancel the `.part` file is removed.
- `pub fn delete(app_data: &Path) -> io::Result<()>`
- `pub fn ready_model(app_data: &Path) -> Option<PathBuf>` — `Some` only if the file exists **and** has size `487614201` (full hash checked at download time; size check at load keeps startup fast).

- [ ] **Step 1: Tests** in `model.rs`:
  - `host_allowed("https://huggingface.co/x")`, `("https://us.aws.cdn.hf.co/x")` → true; `("http://huggingface.co/x")` (not https), `("https://evil.com/x")`, `("https://hf.co.evil.com/x")`, `("https://huggingface.co.evil.com/x")` → false.
  - `model_path(tmp)` does not start with `paths::data_dir()`.
  - `verify` on a temp file with wrong content → `Ok(false)`.
  - Write a fake `<path>.part`, call the cleanup used on failure → file gone (`cleanup_partial(path)` helper).
  - `ready_model` → `None` for missing file and for a 10-byte file.
- [ ] **Step 2:** `cargo test dictation::model` → FAIL (missing).
- [ ] **Step 3:** Add deps `ureq = "3"` (default rustls), `sha2 = "0.11"`; implement.
- [ ] **Step 4:** Tests + privacy test PASS; `cargo clippy` clean.
- [ ] **Step 5: Commit** `feat: download and verify the dictation model` (crate justifications in body).

### Task 3: Model commands, settings fields, capability

**Files:**
- Modify: `src-tauri/src/dictation/mod.rs`, `src-tauri/src/settings.rs`, `src-tauri/build.rs`, `src-tauri/capabilities/main.json`; then (second commit) `src-tauri/src/lib.rs`, `src/lib/api.ts`, `src-tauri/tests/privacy_config.rs` (`main_window_capability_is_exact` list).

**Interfaces — Produces:**
- Settings fields (serde default): `dictation_shortcut: String = "Alt+Space"`, `nudge_enabled: bool = true`, `nudge_time: String = "21:00"`.
- Commands: `model_status() -> ModelStatus`, `model_download()` (spawns thread; emits `model://progress {done,total}`, then `model://done {ok: bool, error: Option<String>}`), `model_cancel()`, `model_delete()`, `set_dictation_shortcut(accel: String)`, `set_nudge(enabled: bool, time: String)` (rejects time not `HH:MM`, 00–23/00–59).
- TS in `api.ts`: `ModelStatus` type, `modelStatus`, `modelDownload`, `modelCancel`, `modelDelete`, `onModelProgress`, `onModelDone`, `setDictationShortcut`, `setNudge`; `Settings` gains the three fields.

- [ ] **Step 1: Tests:** settings default test asserts the three defaults; old settings JSON without them loads with defaults; `parse_nudge_time("21:00") == Some((21,0))`, `"24:00"`, `"9pm"`, `""` → `None`.
- [ ] **Step 2:** run → FAIL. **Step 3:** implement; register commands in `lib.rs`, `build.rs` `COMMANDS`, `main.json`, and the exact-capability test list.
- [ ] **Step 4:** `cargo test`, `pnpm -s tsc --noEmit` → PASS.
- [ ] **Step 5: Commits** `feat: settings for dictation shortcut and nudge`, `feat: model download commands for the main window`.

### Task 4: Audio capture and transcription loop

**Files:**
- Create: `src-tauri/src/dictation/audio.rs`, `src-tauri/src/dictation/transcribe.rs`
- Modify: `src-tauri/Cargo.toml`, `Cargo.lock` (first commit: deps + audio.rs); then `transcribe.rs`, `dictation/mod.rs`.

**Interfaces — Produces:**
- `audio.rs`: `pub struct Recorder` with `pub fn start() -> Result<Recorder, AudioError>` (default input device via `cpal`, mono mix, into `Arc<Mutex<Vec<f32>>>`), `pub fn take(&self) -> Vec<f32>` (drains, resampled to 16 kHz), drop stops the stream. `pub fn resample_linear(input: &[f32], from_hz: u32, to_hz: u32) -> Vec<f32>`, `pub fn rms(samples: &[f32]) -> f32`. `AudioError::PermissionDenied` maps to the Review Focus #1 message (cpal surfaces denial as a build/play stream error; also check a stream that delivers only zeros for 2 s → same message).
- `transcribe.rs`: `pub struct Seg { pub text: String, pub end_s: f32 }`; `pub fn split_stable(segs: &[Seg], buf_s: f32, margin_s: f32, force_s: f32) -> (String, f32, String)` returns (stable text, seconds of audio to drop, partial text). A segment is stable when `end_s <= buf_s - margin_s`; if `buf_s >= force_s`, every segment except the last is stable. Text trimmed, joined with single spaces. Constants: `margin_s = 2.0`, `force_s = 25.0`. `pub struct Engine` wrapping `whisper_rs::WhisperContext` with `pub fn new(model: &Path) -> Result<Engine, String>` and `pub fn run(&mut self, pcm16k: &[f32]) -> Result<Vec<Seg>, String>` (language `en`, greedy, `no_context`, no printing).

- [ ] **Step 1: Tests:** `resample_linear` 48k→16k of 4800 samples gives 1600; constant signal stays constant. `rms` of zeros is 0. `split_stable`: segs ending at 1.0, 3.0, 4.5 with `buf_s 5.0` → stable = first two, drop 3.0, partial = third; empty segs → all empty, drop 0; `buf_s 26` with three segs → first two stable even if near the end.
- [ ] **Step 2:** FAIL. **Step 3:** add `cpal = "0.18"`, `whisper-rs = { version = "0.16", features = ["metal"] }` (needs `cmake`, present at `/Users/ganggang/Documents/.brew/bin/cmake`); implement.
- [ ] **Step 4:** tests PASS. Add privacy test `audio_modules_do_not_touch_disk`: `audio.rs` and `transcribe.rs` source contains none of `std::fs`, `File::`, `OpenOptions`. PASS.
- [ ] **Step 5: Commits** `feat: capture microphone audio in memory`, `feat: split Whisper output into stable and live text`.

### Task 5: Dictation session commands and events

**Files:**
- Modify: `src-tauri/src/dictation/mod.rs`, `src-tauri/src/lib.rs`, `src-tauri/build.rs`, `src-tauri/capabilities/main.json`; second commit `src/lib/api.ts`, `src-tauri/tests/privacy_config.rs`, `src-tauri/Info.plist` (create).

**Interfaces — Produces:**
- Managed state `Dictation(Mutex<Option<Session>>)`; the loaded `Engine` is cached after first use.
- `dictation_start() -> Result<(), String>`: error `"no-model"` when `ready_model` is `None`; error if already running. Spawns a worker: every 1 s take audio, append to buffer, run engine, `split_stable`, emit `dictation://final {text}` when stable is non-empty (then drop that audio), always emit `dictation://partial {text}`. Stops itself after 60 s with `rms < 0.01` per second, emitting `dictation://stopped {reason: "silence"}`.
- `dictation_stop()`: stops recording, transcribes the rest, emits its text as one `final`, then `stopped {reason: "user"}`. Errors during a session emit `stopped {reason: "error", message}`.
- Events go to the `main` window only (`emit_to("main", …)`).
- TS: `dictationStart`, `dictationStop`, `onDictationPartial`, `onDictationFinal`, `onDictationStopped`.
- `src-tauri/Info.plist` with `NSMicrophoneUsageDescription` (exact text in Global Constraints).

- [ ] **Step 1: Test:** `dictation_start` logic split into `fn check_can_start(model: Option<&Path>, running: bool) -> Result<(), &'static str>` → `"no-model"`, `"already-running"`, `Ok`.
- [ ] **Step 2:** FAIL → **Step 3:** implement → **Step 4:** `cargo test`, `cargo clippy`, `tsc` PASS.
- [ ] **Step 5: Hand check (owner, `pnpm tauri dev`)**: after Task 7 UI exists; record in progress log.
- [ ] **Step 6: Commits** `feat: dictation session commands`, `feat: microphone usage text and dictation API`.

### Task 6: Frontend decisions — target routing and hold/tap

**Files:**
- Create: `src/dictation/target.ts`, `src/dictation/target.test.ts`, `src/dictation/ptt.ts`, `src/dictation/ptt.test.ts`

**Interfaces — Produces:**
- `type TargetInfo = { inEditor: boolean; editorConnected: boolean; termId: number | null; isTextInput: boolean }`
- `type Target = { kind: "editor" } | { kind: "terminal"; id: number } | { kind: "input" } | { kind: "today" }`
- `resolveTarget(info: TargetInfo): Target` — editor only if `inEditor && editorConnected`; terminal if `termId !== null`; input if `isTextInput`; else today.
- `joinText(before: string, text: string): string` — prefix one space unless `before` is empty or ends with whitespace.
- `terminalText(text: string): string` — `\r`/`\n` runs → single space, trimmed end.
- `matchesShortcut(e: {key: string; code: string; altKey: boolean; metaKey: boolean; ctrlKey: boolean; shiftKey: boolean}, accel: string): boolean` — accel like `Alt+Space`, `CmdOrCtrl+Shift+D`.
- `ptt(state: PttState, ev: PttEvent): { state: PttState; action: "start" | "stop" | null }` with `PttEvent = { type: "down"; t: number; repeat: boolean } | { type: "up"; t: number }`, `PttState = { active: boolean; downAt: number | null }`, threshold 400 ms.

- [ ] **Step 1: Tests:**
  - `resolveTarget`: each table row of spec §4; `{inEditor:true, editorConnected:false}` → `today`.
  - `terminalText("ls\n-la\r\n")` → `"ls -la"`; never ends with `\n`.
  - `joinText("", "Hi")` → `"Hi"`; `joinText("word", "Hi")` → `" Hi"`; `joinText("word ", "Hi")` → `"Hi"`.
  - `matchesShortcut` Alt+Space true for `{code:"Space", altKey:true}`, false with `metaKey` also set.
  - `ptt`: down(0)→start; up(100)→null (tap keeps going); down(2000)→stop. down(0)→start; repeat downs ignored; up(900)→stop (hold).
- [ ] **Step 2:** `pnpm vitest run src/dictation` → FAIL. **Step 3:** implement. **Step 4:** PASS.
- [ ] **Step 5: Commit** `feat: decide where dictated text goes`.

### Task 7: Listening bar, shortcut, inserting text

**Files:**
- Create: `src/dictation/Dictation.tsx` (controller + bar)
- Modify: `src/shell/Shell.tsx` (mount `<Dictation/>`, status-bar mic button), `src/panes/TerminalPane.tsx` (set `data-term-id` on its host element after spawn), `src/styles.css` (bar styles; second commit if needed with `src/today/CaptureInput.tsx`)

**Interfaces — Consumes:** Task 5 API, Task 6 functions. **Produces:** `startDictation(): Promise<void>`, `stopDictation(): Promise<void>` exported from `Dictation.tsx` (used by palette, buttons, Task 8).

- [ ] **Step 1:** Keydown/keyup listeners on `window` in **capture phase**, `matchesShortcut` against `settings.dictation_shortcut`; on match `preventDefault` + `stopPropagation`, feed `ptt`. Esc while active → stop.
- [ ] **Step 2:** On start, snapshot `document.activeElement` into `TargetInfo` (`EditorView.findFromDOM` for `.cm-editor` ancestors; `closest("[data-term-id]")`; `textarea`/`input[type=text]`). On each `final`: re-check (`view.dom.isConnected`) and insert — editor: `view.dispatch(view.state.replaceSelection(joinText(charBefore, text)))`; terminal: `api.termWrite(id, terminalText(text))`; input: `el.focus(); document.execCommand("insertText", false, joinText(…))`; today: `shell.switchWorkspace("today")`, next frame focus `[aria-label="Capture a thought"]`, insert as input.
- [ ] **Step 3:** `no-model` error → `ask("Dictation needs a one-time download of about 470 MB. Download now?")`; yes → `modelDownload`, bar shows progress % and a Cancel button.
- [ ] **Step 4:** Bar (bottom center, above status bar): pulsing mic dot, `m:ss` timer, partial text in `--muted`; error text in `--danger-text`. Status bar gets a mic button (`Icon name="mic"`). `CaptureInput`'s disabled `.capture-voice` button: enable, focus the textarea, then `startDictation()`.
- [ ] **Step 5:** Palette commands in `src/palette/commands.ts`: "Start dictation", "Download dictation model…", "Delete dictation model", "Change dictation shortcut…".
- [ ] **Step 6:** `pnpm -s tsc --noEmit`, `pnpm test`, `cargo test` PASS.
- [ ] **Step 7: Commits** (each <5 files): `feat: listening bar and dictation shortcut`, `feat: dictation from buttons and the palette`.
- [ ] **Step 8: Hand checks (owner)** — spec §8 rows 1–7 and 9; write results in the progress log.

### Task 8: Daily nudge

**Files:**
- Create: `src-tauri/src/nudge.rs`
- Modify: `src-tauri/Cargo.toml`, `Cargo.lock`, `src-tauri/src/lib.rs`; second commit `src/dictation/Dictation.tsx`, `src/palette/commands.ts`.

**Interfaces — Produces:**
- `pub fn should_nudge(now: NaiveDateTime, launched: NaiveDateTime, enabled: bool, at: (u32, u32), last: Option<NaiveDate>, page_has_text: bool) -> bool` — true only when enabled, `now.time() >= at`, today's `at` is after `launched`, `last != Some(today)`, and `!page_has_text`.
- `pub fn page_has_text(path: &Path) -> bool` — file exists and has non-whitespace content.
- Background thread checks every 30 s; on fire sets `last = today`, sends via `mac-notification-sys` with `wait_for_click(true)` on its own thread; on click: `tray::show_main` + `emit_to("main", "nudge://open", ())`.
- Frontend on `nudge://open`: `todayPath()`, switch to notes, open editor at last line (`line: 1e9` — `jumpToLine` clamps and focuses), poll ≤2 s until `activeElement` is inside that `.cm-editor`, then `startDictation()`.
- Palette: "Set journal nudge time…" (input, `HH:MM`), "Turn journal nudge off" / "on".

- [ ] **Step 1: Tests** for `should_nudge`: fires at 21:00 launched 09:00; not at 20:59; not when disabled; not when `last == today`; not when page has text; **not** when launched at 21:30 (time passed before launch). `page_has_text`: missing → false; `"  \n"` → false; `"# Title"` → true.
- [ ] **Step 2:** FAIL → **Step 3:** implement (`mac-notification-sys = "0.6"`; call `set_application("dev.bigapp.app")` once).
- [ ] **Step 4: Spike check first** in dev: does the click callback fire? If not (unbundled dev app), test once in a debug bundle the owner approves. **If click cannot be caught**, use the spec §9 fallback: on main-window focus within 10 minutes of a nudge, open today's page with the cursor at the end and show the bar's "Press ⌥Space to talk" hint — **never** start the mic without owner action. Record which path shipped in the progress log.
- [ ] **Step 5:** tests, clippy, tsc PASS. **Commits** `feat: daily journal nudge`, `feat: open today's page from the nudge`.

### Task 9: Finish

**Files:** `src/today/Today.tsx` (remove the "Journal / Step 3" row from `LATER`), progress log.

- [ ] **Step 1:** Remove the Journal row; tsc PASS. Commit `chore: journal is no longer coming later`.
- [ ] **Step 2:** Full checks: `cargo test`, `cargo clippy -- -D warnings`, `pnpm test`, `pnpm -s tsc --noEmit`, `pnpm build`, `cargo audit`, `pnpm audit`. Paste outputs into the progress log.
- [ ] **Step 3:** Owner hand checks: spec §8 rows 8 and 10 (nudge; Little Snitch/LuLu shows only `huggingface.co`/`*.hf.co`, only during a download).
- [ ] **Step 4:** Ask the owner before pushing and opening the PR into `dev`.
