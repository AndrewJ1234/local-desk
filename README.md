# big-app

One macOS desktop app for the work day: terminal, code editor, notes, voice journal, habits, money, a browser, and a Today page. It is built with **Tauri 2** (Rust backend) and **React + TypeScript** (frontend).

## Purpose

big-app replaces the group of apps you use while coding (VS Code, a terminal, Obsidian, a browser, a budget sheet) with one window. It is also a **second brain**: a place to write notes, speak a journal, and see your own habits over time.

Two goals drive it:

1. **Trust.** Your personal data (notes, journal, voice, habits, money) stays on your Mac. There is no account, no cloud sync, and no telemetry.
2. **Learning.** It is a long project to learn how to plan and steer a big codebase. The owner plans and reviews; AI writes the code.

## What is in it

| Area | What it does |
|---|---|
| Terminal | A real shell in a pane (xterm.js). It can run AI coding tools. New terminals never open in the data folder. |
| Code | A CodeMirror editor and a file tree. |
| Notes | Plain `.md` files with `[[wikilinks]]`, backlinks, search, a graph, and a daily page. |
| Dictation | Push-to-talk voice to text. Whisper runs on your Mac. |
| Habits | Screen time and habits that you mark yourself. |
| Money | Purchases, budgets, and stock holdings, entered by voice. |
| Browser | Web pages in a pane. This pane cannot read your data. |
| Today | Weather, stocks, news, and today's habits. |

## Privacy rules

- Notes and journal are Markdown files. Structured data is in SQLite. Both are in `~/big-app-data`.
- Only the Rust backend makes network calls. The UI webviews have no network access.
- Outbound requests carry only public data: tickers, a city name for weather, and fixed news feed addresses.
- AI that reads your data runs on your Mac.
- Secrets are in the macOS Keychain.

See [`CLAUDE.md`](CLAUDE.md) for the full list. Tests in `src-tauri/tests/privacy_config.rs` fail if a rule is broken.

## Download

[Download for Mac (Apple Silicon)](https://github.com/AndrewJ1234/local-desk/releases/latest/download/local-desk-mac-arm64.dmg) — or build it yourself, see [Run it](#run-it).

The app is not notarized by Apple yet, so macOS blocks the first launch. To install:

1. Open the `.dmg` and drag the app to Applications.
2. Open the app once. macOS says it can't be opened; click **Done**.
3. Go to System Settings → Privacy & Security, scroll down, and click **Open Anyway** next to big-app. Confirm with your password.
4. For dictation and the voice journal, click **Allow** when macOS asks for the microphone. If you missed it, turn big-app on in System Settings → Privacy & Security → Microphone.

Found a bug? [Open an issue](https://github.com/AndrewJ1234/local-desk/issues/new/choose). Please leave out personal data.

## Run it

### What you need

- macOS
- [Rust](https://rustup.rs) (stable)
- Node.js and [pnpm](https://pnpm.io)
- Xcode Command Line Tools: `xcode-select --install`
- `cmake` (to build Whisper): `brew install cmake`

### Start the app

```sh
pnpm install
pnpm tauri dev
```

The first build compiles the Rust code and Whisper. It takes some minutes. After that, builds are fast.

On first start, the app makes the data folder `~/big-app-data`. Dictation needs a Whisper model (`ggml-small.en.bin`, about 466 MB). The app downloads it only when you tell it to.

### Build a release app

```sh
pnpm tauri build
```

The `.app` file goes to `src-tauri/target/release/bundle/macos/`.

### Run the tests

```sh
pnpm test                          # frontend tests (vitest)
pnpm exec tsc --noEmit             # type check
cd src-tauri && cargo test         # Rust tests, with the privacy tests
```

## Project layout

```
src/          React frontend, one folder per module (notes, money, today, ...)
src-tauri/    Rust backend: file I/O, SQLite, terminal, network, Whisper
docs/         Vision, per-step specs, and plans
```
