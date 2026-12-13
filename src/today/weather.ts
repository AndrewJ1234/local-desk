// View helpers for the week strip and sheet. Rust sends °C; the unit is a view setting.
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

export type Sky = "sun" | "partly" | "cloud" | "fog" | "rain" | "snow" | "storm";

/** Which icon a WMO weather code gets. */
export function sky(code: number): Sky {
  if (code <= 1) return "sun";
  if (code === 2) return "partly";
  if (code === 3) return "cloud";
  if (code === 45 || code === 48) return "fog";
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return "snow";
  if (code >= 95) return "storm";
  return "rain"; // drizzle, rain, showers
}

/** Wind in the unit's usual measure: mph with °F, km/h with °C. */
export const wind = (kmh: number, unit: Unit) => (unit === "f" ? `${Math.round(kmh * 0.621)} mph` : `${Math.round(kmh)} km/h`);

/** `HH:MM` (city time) as this Mac's short clock, e.g. "7:16 AM". */
export function clock(hhmm: string): string {
  const [h, m] = hhmm.split(":").map(Number);
  return new Date(2000, 0, 1, h, m).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

/** SVG path through `values` spread over w×h; `y` maps a value to 0 (top) … 1 (bottom). Gaps (null) break the line. */
export function linePath(values: (number | null)[], w: number, h: number, y: (v: number) => number): string {
  const step = w / Math.max(values.length - 1, 1);
  let out = "";
  let pen = false;
  values.forEach((v, i) => {
    if (v === null) return void (pen = false);
    out += `${pen ? "L" : "M"}${(i * step).toFixed(1)} ${(y(v) * h).toFixed(1)} `;
    pen = true;
  });
  return out.trim();
}

/** Like `linePath`, but each unbroken run is closed down to the bottom edge, to fill as an area. */
export function areaPath(values: (number | null)[], w: number, h: number, y: (v: number) => number): string {
  const step = w / Math.max(values.length - 1, 1);
  const runs: string[] = [];
  let run: string[] = [];
  let lastX = "";
  const close = () => {
    if (run.length) runs.push(`M${run[0].split(" ")[0]} ${h.toFixed(1)} L${run.join(" L")} L${lastX} ${h.toFixed(1)} Z`);
    run = [];
  };
  values.forEach((v, i) => {
    if (v === null) return close();
    lastX = (i * step).toFixed(1);
    run.push(`${lastX} ${(y(v) * h).toFixed(1)}`);
  });
  close();
  return runs.join(" ");
}

/** "Today" for the first day, else the weekday of `YYYY-MM-DD` (the city's own date). */
export function dayName(date: string, index: number, weekday: "short" | "long" = "short"): string {
  if (index === 0) return "Today";
  const [y, m, d] = date.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday });
}

/** The list with item `i` one place earlier. */
export function moveUp<T>(list: T[], i: number): T[] {
  if (i <= 0 || i >= list.length) return list;
  const next = [...list];
  [next[i - 1], next[i]] = [next[i], next[i - 1]];
  return next;
}
