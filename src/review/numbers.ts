// The Review page's numbers, heatmap, habit rows and spending list. Pure; dates are local days.
import type { Habit, MoneyEntry, UsageRow } from "../lib/api";
import { addDays, duration, iso, markedRow, matchesTargets, type Marks } from "../habits/stats";
import { weekDays } from "./week";

export interface DayCounts { day: string; captures: number; notes: number }
/** Previous Monday through this Sunday (entries also reach back to the 1st of the month of `ref`). */
export interface WeekData {
  habits: Habit[];
  marks: Marks;
  usage: UsageRow[];
  entries: MoneyEntry[];
  budgetCents: number | null;
  counts: DayCounts[];
}
export interface Stat {
  label: string;
  value: string;
  change: string | null;
  points: number[];
  prev: number[] | null;
  sentence: string;
}

/** The "as of" day: today for the current week, Sunday for a past week. */
export const ref = (monday: Date, today: Date): Date => {
  const sun = addDays(monday, 6);
  return today < sun ? today : sun;
};

const FALLBACK = ["big-app · Code", "big-app · Terminal"];
export const focusTargets = (habits: Habit[]): string[] => {
  const t = habits.find((h) => h.name === "Coding" && !h.archived)?.targets;
  return t?.length ? t : FALLBACK;
};

export const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
export const dollars = (cents: number) => `$${Math.round(cents / 100).toLocaleString("en-US")}`;
const perDay = <T extends { day: string }>(days: string[], rows: T[], f: (r: T) => number) =>
  days.map((d) => sum(rows.filter((r) => r.day === d).map(f)));
export const minutesOn = (usage: UsageRow[], targets: string[], days: string[]) =>
  perDay(days, usage.filter((r) => matchesTargets(targets, r)), (r) => r.seconds / 60);

interface Hits { hits: number[]; done: number; target: number; dots: boolean[] | null }

/** One definition of "hit", for week `monday` as of `asOf`. */
function habitHits(h: Habit, d: WeekData, monday: Date, asOf: Date): Hits {
  const days = weekDays(monday);
  const cut = iso(asOf);
  if (h.kind === "marked") {
    const m = markedRow(h, d.marks, "week", asOf);
    return {
      hits: days.map((x) => (d.marks.has(`${h.id}:${x}`) ? 1 : 0)),
      done: m.done,
      target: m.target,
      dots: h.rhythm === "weekly" ? null : m.dots,
    };
  }
  const mins = minutesOn(d.usage, h.targets, days);
  const prevAvg = sum(minutesOn(d.usage, h.targets, weekDays(addDays(monday, -7)))) / 7;
  const hit = (m: number) =>
    h.direction === "more" ? m > 0 : h.direction === "limit" ? m <= (h.limit_min ?? 0) : h.direction === "less" ? m <= prevAvg : false;
  const dots = days.map((x, i) => x <= cut && hit(mins[i]));
  return { hits: dots.map(Number), done: dots.filter(Boolean).length, target: 7, dots };
}

const active = (d: WeekData) => d.habits.filter((h) => !h.archived);

export function habitRows(d: WeekData, monday: Date, today: Date) {
  const asOf = ref(monday, today);
  return active(d).map((h) => {
    const { dots, done, target } = habitHits(h, d, monday, asOf);
    return { name: h.name, dots, done, target };
  });
}

const change = (cur: number, prev: number): string | null => {
  if (prev === 0) return null;
  const p = Math.round(((cur - prev) / prev) * 100);
  return `${p >= 0 ? "+" : ""}${p}%`;
};
const vsLast = (c: string | null) =>
  c === null ? "" : c === "+0%" ? "Same as last week." : `${c[0] === "+" ? "Up" : "Down"} ${c.slice(1)} on last week.`;

export function weekNumbers(d: WeekData, monday: Date, today: Date): Stat[] {
  const asOf = ref(monday, today);
  const cut = iso(asOf);
  const days = weekDays(monday);
  const prevMonday = addDays(monday, -7);
  const prevDays = weekDays(prevMonday);
  const upTo = (xs: number[]) => sum(xs.filter((_, i) => days[i] <= cut));

  const stat = (label: string, points: number[], prev: number[], value: string, sentence: (c: string | null) => string): Stat => {
    const c = change(upTo(points), sum(prev));
    return { label, value, change: c, points, prev: sum(prev) === 0 ? null : prev, sentence: sentence(c) };
  };

  const targets = focusTargets(d.habits);
  const focus = minutesOn(d.usage, targets, days);

  const caps = (ds: string[]) => perDay(ds, d.counts, (r) => r.captures);
  const notes = sum(perDay(days, d.counts, (r) => r.notes));

  const hits = active(d).map((h) => habitHits(h, d, monday, asOf));
  const goals = sum(hits.map((x) => x.target));
  const done = sum(hits.map((x) => x.done));
  const prevAsOf = addDays(prevMonday, 6);
  const prevHits = active(d).map((h) => habitHits(h, d, prevMonday, prevAsOf));

  const spend = (ds: string[]) => perDay(ds, d.entries, (r) => r.cents);
  const spent = upTo(spend(days));
  const month = cut.slice(0, 7);
  const monthSoFar = sum(d.entries.filter((e) => e.day.startsWith(month) && e.day <= cut).map((e) => e.cents));
  const purchases = d.entries.filter((e) => days.includes(e.day) && e.day <= cut).length;

  return [
    stat("Focus time", focus, minutesOn(d.usage, targets, prevDays), duration(upTo(focus)), vsLast),
    stat("Ideas captured", caps(days), caps(prevDays), String(upTo(caps(days))), () => `${notes} ${notes === 1 ? "note" : "notes"} edited`),
    stat(
      "Habits kept",
      days.map((_, i) => sum(hits.map((x) => x.hits[i]))),
      days.map((_, i) => sum(prevHits.map((x) => x.hits[i]))),
      `${done}/${goals}`,
      () => `Kept ${goals ? Math.round((done / goals) * 100) : 0}% of goals.`,
    ),
    stat("Spent", spend(days), spend(prevDays), dollars(spent), () =>
      d.budgetCents === null ? `${purchases} ${purchases === 1 ? "purchase" : "purchases"}` : `${dollars(spent)} this week · ${dollars(monthSoFar)} of ${dollars(d.budgetCents)} this month`,
    ),
  ];
}

export function heatmap(d: WeekData, monday: Date) {
  const days = weekDays(monday);
  const by = new Map<string, number[]>();
  for (const r of d.usage) {
    const i = days.indexOf(r.day);
    if (i < 0) continue;
    const name = r.domain !== "" ? r.domain : r.app;
    const row = by.get(name) ?? Array<number>(7).fill(0);
    row[i] += r.seconds;
    by.set(name, row);
  }
  const cautioned = active(d).filter((h) => h.direction === "limit" || h.direction === "less").flatMap((h) => h.targets);
  return [...by]
    .map(([name, ds]) => ({ name, days: ds, total: sum(ds), caution: cautioned.includes(name) }))
    .sort((a, b) => b.total - a.total)
    .slice(0, 4);
}

export function topSpending(d: WeekData, monday: Date) {
  const days = weekDays(monday);
  return d.entries
    .filter((e) => days.includes(e.day))
    .map((e) => ({ item: e.item, cents: e.cents }))
    .sort((a, b) => b.cents - a.cents)
    .slice(0, 5);
}

export function isEmpty(d: WeekData, monday: Date): boolean {
  const days = weekDays(monday);
  const inWeek = (day: string) => days.includes(day);
  return !(
    d.usage.some((r) => inWeek(r.day)) ||
    [...d.marks].some((m) => inWeek(m.split(":")[1])) ||
    d.entries.some((e) => inWeek(e.day)) ||
    d.counts.some((c) => inWeek(c.day) && (c.captures > 0 || c.notes > 0))
  );
}
