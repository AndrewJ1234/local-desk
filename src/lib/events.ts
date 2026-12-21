// Events between UI modules (observer pattern). The names live only here, so a misspelt name is
// a compile error, not a listener that silently never fires. Events from Rust are in api.ts.
export type AppEvent =
  | "project-changed" // the active project changed, or a project was closed
  | "project-color-changed" // a project's color changed (its dock's --project-color is set)
  | "settings-changed" // settings were saved
  | "prefs-changed" // editor or start-up preferences changed (settings/prefs.ts)
  | "theme-changed" // the app theme changed (theme/theme.ts)
  | "habits-changed" // habits or screen-time data changed outside the Habits view
  | "weather-edit" // open the weather sheet on Today
  | "habit-new" // open the new-habit sheet
  | "money-log" // open Finance → Spending with the field focused
  | "browser-open" // a pending URL waits in browser/open.ts
  | "review-open" // open the Weekly Review on Today
  | "zoom-changed" // ⌘= / ⌘− / ⌘0 changed the app zoom (shell/zoom.ts)
  | "new-file" // ⌘N in Code: ask for a file name in the open project
  | "browser-new-tab" // ⌘T in the Browser
  | "browser-close-tab" // ⌘W in the Browser
  | "send-task-to-reminders" // palette: send the task line under the cursor to Reminders
  | "share-note" // palette: open the macOS Share menu for the focused note
  | "note-history"; // palette: toggle the History panel of the focused note

const name = (e: AppEvent) => `big-app://${e}`;

export const emit = (e: AppEvent) => {
  window.dispatchEvent(new Event(name(e)));
};

/** Returns the function that stops listening (fits a `useEffect` cleanup). */
export function on(e: AppEvent, fn: () => void): () => void {
  window.addEventListener(name(e), fn);
  return () => window.removeEventListener(name(e), fn);
}
