import type * as api from "../lib/api";
import { deg, type Unit } from "./weather";

export type GlanceItem = { key: "weather" | "habits" | "stocks" | "spent"; text: string; stale?: boolean; spark?: number[] };

/** null = loading or no city; "error" = failed with no reading to show. */
export function weatherGlance(list: api.CityWeather[] | undefined, failed: boolean, unit: Unit): GlanceItem | "error" | null {
  const first = list?.[0];
  if (list && !first) return null;
  if (!first) return failed ? "error" : null;
  if (!first.now) return "error";
  const text = `${deg(first.now.temp_c, unit)}° ${first.city.label.split(",")[0]}`;
  return failed ? { key: "weather", text, stale: true } : { key: "weather", text };
}

/** Cents spent on `today` (YYYY-MM-DD). */
export const spentToday = (entries: api.MoneyEntry[], today: string): number =>
  entries.reduce((s, e) => (e.day === today ? s + e.cents : s), 0);
