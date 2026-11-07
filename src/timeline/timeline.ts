import type { Hit } from "../lib/api";

const key = (y: number, m: number) => `${y}-${String(m + 1).padStart(2, "0")}`;

/** Thoughts per local month, from the oldest to the newest month, with empty months as 0. */
export function monthCounts(hits: Hit[]): { month: string; count: number }[] {
  if (hits.length === 0) return [];
  const counts = new Map<string, number>();
  for (const h of hits) {
    const d = new Date(h.date_ms);
    const k = key(d.getFullYear(), d.getMonth());
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  const times = hits.map((h) => h.date_ms);
  const first = new Date(Math.min(...times));
  const last = new Date(Math.max(...times));
  const month = new Date(first.getFullYear(), first.getMonth(), 1);
  const end = new Date(last.getFullYear(), last.getMonth(), 1);
  const out = [];
  while (month <= end) {
    const k = key(month.getFullYear(), month.getMonth());
    out.push({ month: k, count: counts.get(k) ?? 0 });
    month.setMonth(month.getMonth() + 1);
  }
  return out;
}
