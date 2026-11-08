# Step 3 — Voice Dictation and the Daily Nudge

**Date:** 2026-11-07
**Conforms to:** `2026-11-05-vision-design.md` (privacy invariants in §6 and `CLAUDE.md` apply throughout). Builds on step 1 (shell, settings, quick capture) and step 2 (daily page, index).

## 1. Intent

The owner wants to speak instead of type, "like normal dictation": press a key anywhere in big-app, speak, and see the words appear where the cursor is. A journal entry is simply dictated text on today's daily page — no new file type, no special format.

The vision (§8.4) calls this step "voice journaling + nudges". After the design conversation it is narrower and more general: **dictation into any text place in big-app**, plus **one daily notification** that invites the owner to talk about their day.

Done when the owner can press one key in the editor, the terminal, or the Today page, speak, watch the words appear while speaking, and find them at the cursor; and when a 9 pm notification, clicked, opens today's page ready to dictate.

## 2. Goals, non-goals, anti-goals

**Goals**
1. **Dictation at the cursor** in every text place in the main window (§4).
2. **Words visible while speaking** — not only after stopping.
3. **On-device transcription** with Whisper, English only.
4. **One-time model download**, started by the owner.
5. **Daily nudge** notification at an owner-chosen time; clicking it opens today's page and starts dictation.

**Non-goals (later steps)** — owner decisions 2026-11-07 unless marked
- **AI reminders from journal text** ("I told mom I'd buy milk Saturday" → reminder on Saturday). Needs a local language model (Ollama). Own step after step 3.
- **Voice commands** ("voice note for 12 November", timestamp headings). Same later step as AI reminders.
- **Phone capture** (phone → API → app, or a synced phone app). Sends journal data over a network; needs its own privacy design. No preparatory work in step 3.
- **Dictation into other apps** (Safari, Messages). macOS dictation covers those; big-app would need Accessibility permission.
- **Languages other than English.**
- **Keeping audio.** Vision §8.4 offered "option to keep it"; the owner wants dictated text only, so audio is never saved in step 3. *(Assistant's call.)*
- **Smarter nudge timing** (end of work session) — vision already defers it.
- **Dictation in the quick-capture window** (the ⌘⇧N window that floats over other apps). It has a deliberately minimal capability; adding microphone access there is a separate decision. *(Assistant's call — easy follow-up.)*

**Anti-goals (failure even if it works)**
- Audio or transcript leaving the machine, or audio written to disk.
- The microphone on without an obvious on-screen sign.
- Any sense of duty (same rule as step 2): no "you didn't journal today", no streaks, no repeat nudges, no badge. The nudge is one gentle invitation, and it stays silent if the owner already wrote today.
- Dictated text sent to the terminal and **run** without the owner pressing Return.

## 3. How dictation feels

- **Shortcut: ⌥Space** inside the main window (changeable from the palette, like the capture shortcut). *(Assistant's call: ⌘Space is Spotlight, ⌃Space switches input source, ⌘K/⌘P are taken.)*
  - **Tap** ⌥Space: start; tap again (or Esc) to stop. For long entries.
  - **Hold** ⌥Space (longer than ~0.4 s): talk while held; release stops. Like hold-to-talk.
- **Palette:** "Start dictation" command (⌘K). **Button:** a mic button in the status bar.
- **While listening:** a small bar near the bottom of the window shows a pulsing mic sign, elapsed time, and the words heard so far (latest words may still change). The mic sign is the "obvious sign" from §2.
- **Text lands at the cursor** as it becomes stable, so the owner sees it grow in place. Words that may still change stay in the bar until stable. *(Exact split between bar and target is left to the builder; requirement: a spoken word is visible somewhere on screen within ~2 s on an Apple-silicon Mac.)*
- **Stop:** remaining text is finalized and inserted. One dictation session = one undo step in the editor, if practical.
- **Auto-stop** after a long silence (builder picks, ~60 s) so a forgotten session does not keep the mic open.

## 4. Where the text goes

The target is fixed when dictation **starts** (the focused place at that moment):

| Focused place | Result |
|---|---|
| Editor pane (note or code file) | Inserted at the cursor, replacing any selection. Saved by the normal save path. |
| Terminal pane | Written to the shell as if typed. **Never** followed by Return; the owner runs it. |
| Today page capture field, or any other text input in the main window | Inserted at the cursor. |
| Nothing text-like focused (Today page with no focus, thought map, timeline, sidebar) | Switch to Today and insert into its capture field, which the owner saves with Enter as usual. |

If the target closes during dictation, the text goes to the Today capture field instead, so nothing spoken is lost.

## 5. The model

- **`small.en`** Whisper model in `ggml` format (~470 MB), run through `whisper.cpp` bindings with Metal acceleration. *(Assistant's call; English only per owner.)*
- **Download:** owner starts it from the palette ("Download dictation model…") or from the prompt shown the first time they press ⌥Space without a model. Shows size, progress, and cancel. Never starts by itself.
- Fixed source URL and a **SHA-256 pinned in code**; a file that does not match is deleted and never loaded. Partial downloads are not used.
- Stored in the app's support folder (beside `settings.json`), **not** in the data folder — it is not personal data and must not be indexed or synced with notes.
- A "Delete dictation model" palette command frees the space.

## 6. The daily nudge

- One macOS notification per day at a time set from the palette ("Set journal nudge time…"); default **9:00 pm**; "Turn journal nudge off/on" command. Stored in `settings.json`.
- Text: "Got 2 minutes? Tell me about your day."
- **Skipped** when today's daily page already has text, or when the time passed while the app was not running (no catch-up nudge on launch).
- **Click:** bring big-app forward, open today's daily page, cursor at the end, start dictation.
- Requires the app to be running; big-app already lives in the menu bar and can launch at login (step 1).
- First use asks macOS for notification permission; if refused, the palette command says so instead of failing silently.

## 7. Privacy & security

Privacy-critical modules (per `CLAUDE.md`): audio capture, the model download (the first network code in the app), and the capability changes.

- **Audio:** captured in Rust from the default input device, kept in memory only, dropped when the session ends. Never written to disk, never sent to the webview (only text is sent). *(Assistant's call: Rust capture keeps the webview free of microphone access.)*
- **Transcription:** in Rust, in process. Text goes only to the main window.
- **Network:** the model download is the single network call. It lives in **one small Rust module**, can reach **only** a pinned list of hosts (the model host plus the download CDN it redirects to; redirects to any other host are refused), sends no personal data (fixed URL, no cookies, a generic user agent), and runs only when the owner starts it — the vision's "model downloads" exception. Webviews still have no network access; CSP unchanged.
- **Microphone permission:** `NSMicrophoneUsageDescription` in the app's Info.plist, plain wording ("big-app transcribes your voice on this Mac. Audio never leaves the Mac."). In `pnpm tauri dev`, macOS asks on behalf of the terminal app; that is expected.
- **Capabilities:** new commands (start/stop dictation, model status/download/delete, nudge settings) granted to the main window only. The capture window stays unchanged.

**Tests that must exist** (each fails if its invariant breaks):
1. `macos_build_has_no_http_crates` is **replaced** by a test that allows exactly one HTTP client crate, used only by the download module (e.g. no other `src` file references it). Explain this change in the PR.
2. The download module refuses any URL, including a redirect target, whose host is not on the pinned list.
3. A file with the wrong SHA-256 is deleted and reported as failed; the model loader refuses a file that has not passed the check.
4. The model path is outside the data folder.
5. Audio capture code performs no file writes (structure the module so this is checkable, e.g. it has no `std::fs` use).
6. Nudge decision (pure function): fires at the set time; skipped when off, when today's page has text, or when the time passed before launch.
7. Target routing (pure function): each row of the §4 table, including "terminal text never ends with a newline".
8. Existing capability tests updated only by the new main-window grants; the capture window test stays as is.

## 8. Acceptance criteria

- [ ] First ⌥Space with no model offers the download; download shows progress; a corrupted file is rejected.
- [ ] In a note: hold ⌥Space, speak a sentence, release → the sentence is at the cursor and saves normally.
- [ ] Words appear on screen while still speaking (within ~2 s).
- [ ] Tap mode: tap, speak for a minute, tap → full text inserted.
- [ ] In the terminal: dictated text sits at the prompt and does not run until Return.
- [ ] With nothing focused: text lands in the Today capture field.
- [ ] The mic sign is visible the whole time the mic is on; Esc stops.
- [ ] Nudge at the set time opens today's page and starts dictation; no nudge on a day the page already has text.
- [ ] No audio file appears anywhere on disk after a session.
- [ ] Little Snitch/LuLu: the only outbound connections are to the pinned model hosts, only during a download the owner started.
- [ ] §7 tests pass; `cargo audit` / `pnpm audit` clean or exceptions explained.

## 9. Left to the builder

- Crate choices (Whisper bindings, audio capture, HTTP client, notifications), each justified per `CLAUDE.md`; small and widely used.
- How "live" text is produced (e.g. re-transcribing a sliding window every second) within the ~2 s target.
- Exact look of the listening bar and status-bar mic button, within the existing macOS look.
- How hold vs. tap is detected; silence threshold for auto-stop.
- How a notification click reaches the app. *Risk:* Tauri's notification plugin has limited click handling on macOS desktop; verify early. If a click cannot be caught, the fallback is: clicking the notification brings the app forward (macOS default) and the app opens today's page with dictation ready to start on the next ⌥Space — **never** start the microphone without a clear owner action.
- Commit sizing: each commit touches fewer than 5 files and type-checks alone (owner rule).

## 10. Calls made by the assistant (owner to confirm)

- ⌥Space for dictation, tap-to-toggle and hold-to-talk on the same key.
- `small.en` model (~470 MB), stored outside the data folder.
- Audio never saved (vision's "keep audio" option dropped for now).
- Audio captured in Rust, not in the webview.
- Terminal: text typed but never run.
- Nothing focused → Today capture field.
- Nudge default 9:00 pm, skipped if today's page has text, no catch-up nudge.
- Quick-capture window gets no dictation in step 3.
