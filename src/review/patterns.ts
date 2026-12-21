// Plain facts about one week, decided by code; the local model only words suggestions from them. Pure.
import { addDays, duration, iso } from "../habits/stats";
import { dollars, focusTargets, habitRows, minutesOn, ref, sum, type WeekData } from "./numbers";
import { weekDays } from "./week";

/** Up to 5 facts, in rule order (priority), habits in `d.habits` order. */
export function findFacts(d: WeekData, monday: Date, today: Date): string[] {
  const cut = iso(ref(monday, today));
  const days = weekDays(monday);
  const prevDays = weekDays(addDays(monday, -7));
  const live = d.habits.filter((h) => !h.archived);
  const thisWeek = (xs: number[]) => sum(xs.filter((_, i) => days[i] <= cut));
  const mins = (targets: string[]) => minutesOn(d.usage, targets, days);
  const facts: string[] = [];

  // 1. Habit kept under half its target (same hits as the habit rows).
  for (const r of habitRows(d, monday, today)) {
    if (r.target > 0 && r.done / r.target < 0.5) facts.push(`${r.name}: kept ${r.done} of ${r.target} this week.`);
  }
  // 2. Over a weekly limit.
  for (const h of live) {
    if (h.kind !== "measured" || h.direction !== "limit") continue;
    const a = Math.round(thisWeek(mins(h.targets)));
    const cap = (h.limit_min ?? 0) * 7;
    if (a > cap) facts.push(`${h.name}: ${a} min this week, over its ${cap} min weekly limit.`);
  }
  // 3. A "less" habit went up.
  for (const h of live) {
    if (h.kind !== "measured" || h.direction !== "less") continue;
    const a = Math.round(thisWeek(mins(h.targets)));
    const b = Math.round(sum(minutesOn(d.usage, h.targets, prevDays)));
    if (a > b) facts.push(`${h.name}: ${a} min this week, up from ${b}.`);
  }
  // 4. Focus time moved more than 30% (same cut as the Focus time number).
  const targets = focusTargets(d.habits);
  const fa = thisWeek(mins(targets));
  const fb = sum(minutesOn(d.usage, targets, prevDays));
  if (fa > 0 && fb > 0) {
    const pct = Math.round((Math.abs(fa - fb) / fb) * 100);
    if (pct > 30) facts.push(`Focus time ${fa > fb ? "up" : "down"} ${pct}% on last week (${duration(fa)} vs ${duration(fb)}).`);
  }
  // 5. Spending above the weekly share of the monthly budget.
  if (d.budgetCents !== null) {
    const x = sum(d.entries.filter((e) => days.includes(e.day) && e.day <= cut).map((e) => e.cents));
    const [y, m] = cut.split("-").map(Number);
    const share = Math.round((d.budgetCents * 7) / new Date(y, m, 0).getDate());
    if (x > share) facts.push(`Spent ${dollars(x)} this week; weekly share of budget is ${dollars(share)}.`);
  }
  // 6. A daily marked habit missed on days a limit habit went over.
  for (const mh of live.filter((h) => h.kind === "marked" && h.rhythm === "daily")) {
    for (const lh of live.filter((h) => h.kind === "measured" && h.direction === "limit")) {
      const lm = mins(lh.targets);
      const n = days.filter((day, i) => day <= cut && !d.marks.has(`${mh.id}:${day}`) && lm[i] > (lh.limit_min ?? 0)).length;
      if (n >= 2) facts.push(`${mh.name} was missed on ${n} days when ${lh.name} was over its limit.`);
    }
  }
  return facts.slice(0, 5);
}
