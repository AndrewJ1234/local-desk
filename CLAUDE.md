# big-app

All-in-one macOS desktop app — terminal, editor, notes/second brain, voice journal, budget, browser, later markets — built with **Tauri 2** (Rust backend) + **React/TypeScript** frontend.

The owner is the **planner and reviewer**; AI writes the code. Every change must be reviewable by someone who did not write it: small diffs, plain-language PR descriptions, tests as evidence.

## Reporting to the owner

When reporting information to the owner, be extremely concise; sacrifice grammar for concision.

## Source of truth

- Vision, goals, anti-goals, build order: `docs/superpowers/specs/2026-11-05-vision-design.md` — read before starting any new module or spec.
- Per-step specs: `docs/superpowers/specs/` — work only on the current step; each spec must conform to the vision.
- `docs/superpowers/` is git-ignored: the owner's planning stays on this machine. Never commit specs, plans, or handoff notes.

## Privacy invariants (rationale: vision §6)

Every change upholds these. A request that conflicts with one gets flagged to the owner, not implemented.

1. Personal data (notes, journal, voice, activity log, budget, holdings) stays on the machine, in the local data folder: Markdown for notes/journal, SQLite for structured data. Exception: events and reminders the owner creates or edits in big-app are written to the Mac's Calendar/Reminders stores via EventKit; macOS may sync them to the accounts the owner set up (iCloud, Google). big-app itself sends nothing; only a task line the owner explicitly sends leaves a note. Exception: a note the owner explicitly shares through the macOS Share menu (AirDrop, Messages, Mail and so on) is handed to macOS as text; big-app makes no network call, macOS and the app the owner picks do the sending.
2. Network calls originate in Rust only. UI webviews get no network access via Tauri capabilities + CSP. Scoped exceptions: the browser pane's own webview (with zero IPC access to data commands), owner-started model downloads, and the weather and news fetches (Rust only; weather sends a typed city name or city-level coordinates, news sends fixed feed addresses or a held stock's ticker symbol only), and the local Ollama model (Rust only, loopback `127.0.0.1:11434` only): public headlines in for holding summaries, and the week's own data and the About me note in for the Review page; and the owner-started update check and download (Rust only, this repo's GitHub Releases only, app version and platform only).
3. Outbound requests carry public inputs only (tickers, headlines, prices, city-level location for weather) — personal data never goes into a request.
4. AI that reads personal data runs on-device (Ollama/Whisper). Cloud AI is limited to public market data.
5. Secrets live in the macOS Keychain.
6. The activity log records domains + duration and project + duration only; it skips block-listed sites, private mode, terminal command text, and budget amounts.
7. New terminals open outside the data folder.

## Privacy-critical code

Data-folder file I/O, the SQLite layer, and network/capability config are **privacy-critical**: keep them in small, isolated modules; cover each invariant above with a test that fails if it is broken; explain every change to them in plain language in the PR.

## Dependencies

Prefer widely used, actively maintained crates/packages with small dependency trees. Commit lockfiles. Justify each new dependency in the PR.
