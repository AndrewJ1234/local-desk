export type DateChoice = "any" | "today" | "week" | "month" | "3months" | { from: Date; to: Date };

const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

/** Local-time bounds for a search date filter. Open-ended choices run up to `now`. */
export function dateRange(c: DateChoice, now: Date): { fromMs?: number; toMs?: number } {
  if (c === "any") return {};
  if (typeof c === "object") {
    const end = midnight(c.to);
    end.setDate(end.getDate() + 1);
    return { fromMs: midnight(c.from).getTime(), toMs: end.getTime() - 1 };
  }
  const from = midnight(now);
  if (c === "week") from.setDate(from.getDate() - ((from.getDay() + 6) % 7)); // back to Monday
  if (c === "month") from.setDate(1);
  if (c === "3months") {
    const back = new Date(now);
    back.setMonth(back.getMonth() - 3);
    return { fromMs: back.getTime(), toMs: now.getTime() };
  }
  return { fromMs: from.getTime(), toMs: now.getTime() };
}
