# Glossary

Domain terms for big-app. Code, specs and reviews use these names.

- **Workspace**: one of the six top-level views (Browser, Today, Code, Notes, Habits, Finance), switched with ⌘1–6.
- **App action**: one entry in `src/actions.json`: an id, label and key, shown in the File/View menu and the palette, run by one TS handler.
- **Palette command**: a command shown only in the ⌘K palette (theme, nudge, typed input). Not in the menu bar.
- **Command list**: the Rust commands the main window may call, kept in `src-tauri/capabilities/main.json` (`allow-*`).
- **Code project**: a folder opened in the Code workspace, with its own tabs, terminals and color.
