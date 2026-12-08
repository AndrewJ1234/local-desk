# Calendar + reminders on Today — design (phase 1)

Owner request 2026-12-07 (BACKLOG "Calendar + reminders"). Mockup: `2026-12-07-calendar-today-mockup.html` (version C) (owner picked **B**, then switched to **C**, mini day view).

## Why

The owner wants events, reminders and note tasks to move between Mac and phone with no effort. Their Google calendar must show up, and anything added in big-app must appear on the phone.

## Approaches

| | How | Verdict |
|---|---|---|
| **A. macOS EventKit (picked)** | The app reads and writes the Mac's own Calendar + Reminders stores. Google and iCloud sync happens in macOS (System Settings → Internet Accounts). | Picked. The app makes no network calls, so invariants 2–3 hold. Phone sync is free. |
| B. Google Calendar API | Rust OAuth, tokens in the Keychain | Rejected: event titles would leave the app, which breaks invariant 3. |
| C. Local SQLite | Own store | Rejected: nothing reaches the phone. |

Binding: the `objc2-event-kit` crate (same objc2 0.3 family already in `Cargo.toml`). A Swift sidecar was rejected: it would add a second toolchain.

## Goals (phase 1)

1. **Today page, layout C** (mini day view, like Apple Calendar's day view).
   - **Left column, top (above "Your day"):** a "Schedule" section with an hour grid.
     - **Range:** 8 am–8 pm by default, widened to fit any event outside it. Hour labels every 2 h.
     - **Events** are blocks placed by start and length: title plus start time, a 2 px left edge, a neutral fill. Past blocks are faint, and the current one has an accent edge.
     - **Now line:** an accent line with a dot at the current time, shown only while it is inside the range.
     - **All-day events** sit as one row above the grid.
     - **Overlaps:** overlapping events share the width side by side.
     - **Quick add** sits under the grid.
   - **Right column, above News:** a "Reminders" section with incomplete reminders that are due today or overdue, plus undated ones from the default list. Overdue items show their due label in the accent colour. Meta shows "N left".
   - **Glance strip:** unchanged.
2. **Full editing inside the app** (owner answer 3C).
   - **Events:** clicking a block opens an inline editor under the grid with:
     - title;
     - start/end date-time, with an all-day toggle;
     - calendar (writable calendars only);
     - notes.
     - Actions: Save (↵), Delete, **Open meeting note**, Esc to cancel.
   - **Reminders:** the checkbox completes the reminder. Clicking the title opens an inline editor with title, due date-time (optional), list, notes, Save and Delete.
3. **Quick add.** One line, parsed locally in TS, with a live preview line under the input (for example "Event · Fri Dec 11 · 1:00–2:00 pm · Personal").
   - **Reminders:** text starting with "remind me", "todo" or "task", or text with no time, becomes a reminder in the default list. A day without a time gives a due date without a time.
   - **Events:** text with a time becomes an event lasting 1 hour in the default calendar.
   - **Days understood:** today, tomorrow, weekday names (the next one that comes, with today counting if the time is still ahead), and "dec 9" / "12/9".
   - **Times understood:** 6pm, 6:30pm, 18:00, noon. A range ("1-2pm") sets the end time.
   - Enter saves, Esc clears. The palette command "Calendar: Quick Add" focuses the input.
4. **Note line → reminder.**
   - **Trigger:** with the cursor on a `- [ ] …` line, run the palette command "Notes: Send Task to Reminders". There is no default key, because ⌘⇧R is taken in Cursor.
   - **What gets sent:** the line text is run through the quick-add parser, with "remind me" implied.
   - **Marker:** the line gets a trailing `<!-- reminder:<id> -->` marker. Live preview hides it and shows a small "in Reminders" mark.
   - **Completion sync:** when a note opens, its marked lines whose reminders are complete get ticked (`- [x]`).
5. **Open meeting note.** Creates or opens `meetings/YYYY-MM-DD <event title>.md` in the notes folder. The file has front-matter `date`, `event` (the title) and `type: meeting`, and shows up in the notes table.
6. **Permission flow.**
   - **First run:** the sections show "Connect your Mac calendar" with an Allow button, which triggers the macOS prompts for Calendar and Reminders (full access).
   - **Denied:** they show "Calendar access is off — open System Settings". The link opens the Privacy pane, from Rust.
   - **Info.plist:** gets `NSCalendarsFullAccessUsageDescription` and `NSRemindersFullAccessUsageDescription`.
7. **Refresh.** Data reloads with `useRefresh` (60 s + window focus) and after every edit. No change-notification observer.

## Non-goals (phase 1)

- The Calendar tab (week/month, drag to move). That is phase 2, a separate spec, and it should reuse this day-grid component.
- Drag to move or resize blocks on Today.
- Recurring-event editing beyond "this event only".
- Attendees, alerts, locations, colours per calendar, time zones other than local.
- Sending whole notes to the phone (later: the Share menu).
- Any network code.

## Anti-goals

- No app network request carries calendar data.
- Nothing that only works if the app is running for alerts: Reminders.app on the phone and the Mac does the alerting.
- No blue fills. Selection is neutral grey (`var(--pressed)`), and the three-color rule holds: accent only for now/next/overdue.

## Privacy

- **Invariant 1 gets a written exception.** Events and reminders the owner creates or edits live in the owner's macOS Calendar/Reminders stores, which macOS may sync to the accounts the owner set up (iCloud, Google). The app itself sends nothing. This goes in CLAUDE.md and vision §6, and is explained line by line in the PR.
- **Note text:** only the one task line the owner sends leaves the notes folder (into Reminders). Notes are never read in bulk into EventKit.
- **The calendar module is isolated** in `src-tauri/src/calendar/`. It must not depend on any HTTP crate, and a test asserts that by grepping its sources for `reqwest`/`ureq`/`http`.
- **Command grants:** every new command gets an `allow-*` grant in `capabilities/main.json`. The existing `privacy_config` test keeps registered == granted.

## Shape (builder's freedom inside this)

- **Rust:**
  - `calendar/mod.rs` holds the commands and plain serde types:
    - `CalEvent {id, title, start_ms, end_ms, all_day, calendar_id, calendar, notes}`
    - `CalReminder {id, title, due_ms: Option, due_has_time, completed, list_id, list, notes}`
    - `CalSource {id, title, writable, is_default, kind: "event"|"reminder"}`
  - `calendar/store.rs` holds the EventKit calls. One `EKEventStore` lives in app state.
  - Commands: `calendar_status`, `calendar_request_access`, `calendar_day(start_ms, end_ms)`, `calendar_sources`, `event_save`, `event_delete`, `reminder_save`, `reminder_set_done`, `reminder_delete`, `reminders_done(ids)`.
  - `*_save` creates when `id` is empty and updates otherwise, and returns the saved item.
- **TS:**
  - `src/calendar/quickAdd.ts` is a pure parser with tests.
  - `src/today/CalendarCard.tsx` holds the Schedule day grid, the Reminders section, and the inline editors. Grid layout math (block top/height, overlap columns, range widening) lives in a pure `src/calendar/dayGrid.ts`.
  - `src/lib/api.ts` holds the wrappers.
  - A palette entry for each command above.
- **Tests:**
  - Rust: serde shapes, the access-state mapping, and the no-network-crate test. EventKit itself is behind a trait so command logic can be tested without a real store.
  - TS: quick-add parser cases, including every pattern above, "remind me call mom fri 6pm", past-today rollover, and range end.
  - TS: marker insert/strip, and dayGrid placement + overlap cases.

## Settled after builder check (my calls)

- **Dev builds:** permissions work the same way as the microphone does today. `tauri-build` embeds `Info.plist`. The app is self-signed with no sandbox and no hardened runtime, so no entitlements are needed. If `tauri dev` prompts on behalf of the terminal, that's acceptable: the bundled .app is the target.
- **What `calendar_day(start_ms, end_ms)` returns:** `{events, reminders}`.
  - **Events:** occurrences overlapping the range. Recurring events are listed per occurrence.
  - **Reminders:** incomplete ones due before `end_ms` (which includes overdue), plus undated ones in the default list.
  - **Date-only due dates** count as due over that local day. `due_has_time` reflects whether the due date has an hour.
- **Recurring events:** save and delete always use this-event-only.
- **Defaults:** the default calendar and list are EventKit's defaults. There's no override in the app.
- **Quick-add rules:**
  - A day with no time ("dinner fri") becomes a reminder due that day.
  - Bare numbers ("call mom 5") are not times. They stay in the title.
  - The next-weekday rule applies to events and reminders alike.
  - A past month-day ("dec 3" on Dec 7) rolls to next year.
  - Text with no title left over is rejected, and the preview shows "Add a title".
- **Marker sync is completion-only and one-way** (Reminders → note), with no un-tick and no text sync.
  - The tick is an editor-buffer change, so it saves through normal autosave.
  - Unknown or deleted ids are ignored, and the marker stays.
  - Editing the line text does not update the reminder.
- **Meeting note filename:** characters `/ : \ * ? " < > |` in the title become `-`, and the name is trimmed to 80 characters. If the file exists, it is opened, not overwritten.

## Left to the builder

- Exact EventKit predicate calls, threading (EventKit calls off the main thread are fine; the access request is async with a completion block), and objc2 feature flags.
- Editor control widgets: native `<input type="datetime-local">` and `<select>` are fine.
