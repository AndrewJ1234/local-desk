// Events between UI modules (observer pattern). The names live only here, so a misspelt name is
// a compile error, not a listener that silently never fires. Events from Rust are in api.ts.
export type AppEvent =
  | "project-changed" // the open project folder changed
  | "settings-changed" // settings were saved
  | "habits-changed" // habits or screen-time data changed outside the Habits view
  | "habit-new" // open the new-habit sheet
  | "money-log" // open Finance → Spending with the field focused
  | "browser-open"; // a pending URL waits in browser/open.ts

const name = (e: AppEvent) => `big-app://${e}`;

export const emit = (e: AppEvent) => window.dispatchEvent(new Event(name(e)));

/** Returns the function that stops listening (fits a `useEffect` cleanup). */
export function on(e: AppEvent, fn: () => void): () => void {
  window.addEventListener(name(e), fn);
  return () => window.removeEventListener(name(e), fn);
}
