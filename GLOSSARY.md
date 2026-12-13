# Glossary

Domain terms for big-app. Code, specs and reviews use these names.

- **Workspace**: one of the six top-level views (Browser, Today, Code, Notes, Habits, Finance), switched with ⌘1–6.
- **App action**: one entry in `src/actions.json`: an id, label and key, shown in the File/View menu and the palette, run by one TS handler.
- **Palette command**: a command shown only in the ⌘K palette (theme, nudge, typed input). Not in the menu bar.
- **Command list**: the Rust commands the main window may call, kept in `src-tauri/capabilities/main.json` (`allow-*`).
- **Code project**: a folder opened in the Code workspace, with its own tabs, terminals and color.
- **Scene art**: the faint pixel scene behind Today and new tabs, set to Off, Subtle or Full.
- **Dictation key**: double-tap right ⌥ to start speaking, one tap to stop. _Avoid_: hold-to-talk.

## Today

- **Today**: the daily page; the workspace you start the day on. _Avoid_: dashboard, home.
- **Setup line**: one quiet line on Today listing what is not yet set up (city, habits, Calendar); gone once all are done.
- **Capture**: a thought typed or spoken into Today's input, saved to notes.
- **Week strip**: the row of days under Today's date, each with its weather.
- **Day detail**: one day's hourly forecast (temperature, rain chance), opened from the week strip; today's is open by default.
- **Schedule**: Today's calendar section, shown as Day, Week or Month.
- **Side column**: Today's narrow column, in morning order: habits, reminders, news.
- **Reminder list**: a macOS Reminders list that new reminders go into.

## Notes

- **Notes home**: the notes table shown when no note tab is open, with saved views.

## Money

- **Purchase**: one spending entry heard by voice: day, item, amount, account.
- **Owed by**: the person who owes the owner for a purchase ("Sam owes me"). _Avoid_: split, debtor.
