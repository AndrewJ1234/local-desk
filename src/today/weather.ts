// View helpers for the weather card and sheet. Rust sends °C; the unit is a view setting.
export type Unit = "f" | "c";

export const MAX_CITIES = 8;

/** Whole degrees in the chosen unit. */
export const deg = (c: number, unit: Unit) => Math.round(unit === "f" ? (c * 9) / 5 + 32 : c);

export function loadUnit(): Unit {
  try {
    return localStorage.getItem("weatherUnit") === "c" ? "c" : "f";
  } catch {
    return "f";
  }
}

export function saveUnit(u: Unit): void {
  try {
    localStorage.setItem("weatherUnit", u);
  } catch {
    // private mode: the switch still works for this session
  }
}

/** A small text glyph for a WMO weather code (text style, not emoji). */
export function glyph(code: number): string {
  if (code <= 1) return "☀︎";
  if (code <= 3) return "☁︎";
  if (code === 45 || code === 48) return "≋";
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return "❄︎";
  if (code >= 95) return "ϟ";
  return "☂︎"; // drizzle, rain, showers
}

/** "Today" for the first day, else the short weekday of `YYYY-MM-DD` (the city's own date). */
export function dayName(date: string, index: number): string {
  if (index === 0) return "Today";
  const [y, m, d] = date.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: "short" });
}

/** The list with item `i` one place earlier. */
export function moveUp<T>(list: T[], i: number): T[] {
  if (i <= 0 || i >= list.length) return list;
  const next = [...list];
  [next[i - 1], next[i]] = [next[i], next[i - 1]];
  return next;
}
