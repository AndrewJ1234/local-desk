import { emit } from "../lib/events";

// The app theme: a UI preference, kept in localStorage like the other layout choices.
// `<html data-theme="…">` selects the token set; theme/pink.css holds the Pink values.

export type Theme = "dark" | "pink";

const KEY = "theme";

export function loadTheme(): Theme {
  return globalThis.localStorage?.getItem(KEY) === "pink" ? "pink" : "dark";
}

function apply(theme: Theme): void {
  document.documentElement.dataset.theme = theme;
}

export function setTheme(theme: Theme): void {
  globalThis.localStorage.setItem(KEY, theme);
  apply(theme);
  emit("theme-changed");
}

/** Run once per window before the first render. Other windows follow a change through the storage event. */
export function initTheme(): void {
  apply(loadTheme());
  window.addEventListener("storage", (e) => {
    if (e.key !== KEY) return;
    apply(loadTheme());
    emit("theme-changed");
  });
}
