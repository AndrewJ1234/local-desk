// Data for the new-tab home: read from the screen-time log big-app already keeps for its own
// browser (site + seconds per day). Private tabs and block-listed sites never reach that log.
import type { UsageRow } from "../lib/api";
import { addDays, iso } from "../habits/stats";

const BROWSER_APP = "big-app · Browser";
const browsing = (r: UsageRow) => r.app === BROWSER_APP;
// The log keeps only the registrable domain, so an IP address arrives as its last two numbers ("1.10").
const isSite = (d: string) => d !== "" && !/^\d+$/.test(d.slice(d.lastIndexOf(".") + 1));

/** The n sites with the most time, most first. */
export function topSites(rows: UsageRow[], n: number): string[] {
  const total = new Map<string, number>();
  for (const r of rows) if (browsing(r) && isSite(r.domain)) total.set(r.domain, (total.get(r.domain) ?? 0) + r.seconds);
  return [...total].sort((a, b) => b[1] - a[1]).slice(0, n).map(([d]) => d);
}

/** Browsing seconds on each of `days` (YYYY-MM-DD), pages without a site included. */
export function dailySeconds(rows: UsageRow[], days: string[]): number[] {
  const at = new Map(days.map((d) => [d, 0]));
  for (const r of rows) if (browsing(r) && at.has(r.day)) at.set(r.day, at.get(r.day)! + r.seconds);
  return days.map((d) => at.get(d)!);
}

/** The last n local days as YYYY-MM-DD, oldest first, ending with `now`'s day. */
export const lastDays = (now: Date, n: number): string[] => Array.from({ length: n }, (_, i) => iso(addDays(now, i - n + 1)));
