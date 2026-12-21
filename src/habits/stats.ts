// Habit view math: what the main list and the trend lines show. Pure; dates are local days.
import type { Habit, UsageRow } from "../lib/api";

export type Period = "today" | "week" | "month" | "year";
export type TrendRange = "12w" | "6m" | "year";
/** Marks as a set of `"habitId:YYYY-MM-DD"`. */
export type Marks = Set<string>;

const pad = (n: number) => String(n).padStart(2, "0");
export const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

/** Minutes as "1h 05m", or "45 min" under an hour. */
export function duration(min: number): string {
  const m = Math.round(min);
  const h = Math.floor(m / 60);
  return h ? `${h}h ${String(m % 60).padStart(2, "0")}m` : `${m} min`;
}
const mondayOf = (d: Date) => addDays(d, -((d.getDay() + 6) % 7));
const range = (from: Date, n: number) => Array.from({ length: n }, (_, i) => iso(addDays(from, i)));
const daysInMonth = (y: number, m: number) => new Date(y, m + 1, 0).getDate();
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

/** Calendar days of the period that contains `today` (Monday-start weeks). */
export function periodDays(p: Period, today: Date): string[] {
  const y = today.getFullYear();
  const m = today.getMonth();
  switch (p) {
    case "today":
      return [iso(today)];
    case "week":
      return range(mondayOf(today), 7);
    case "month":
      return range(new Date(y, m, 1), daysInMonth(y, m));
    case "year":
      return range(new Date(y, 0, 1), Math.round((new Date(y + 1, 0, 1).getTime() - new Date(y, 0, 1).getTime()) / 864e5));
  }
}

/** The same-length period just before (yesterday, last week, last month, last year). */
function previousDays(p: Period, today: Date): string[] {
  const y = today.getFullYear();
  const m = today.getMonth();
  switch (p) {
    case "today":
      return [iso(addDays(today, -1))];
    case "week":
      return range(addDays(mondayOf(today), -7), 7);
    case "month":
      return range(new Date(y, m - 1, 1), daysInMonth(y, m - 1));
    case "year":
      return periodDays("year", new Date(y - 1, 0, 1));
  }
}

const has = (marks: Marks, h: Habit, day: string) => marks.has(`${h.id}:${day}`);

export interface MarkedRow {
  /** One per day in the week view; empty in month and year (they show a count). */
  dots: boolean[];
  done: number;
  target: number;
  needsWork: boolean;
  /** Larger = further behind; used to pick what to work on. */
  score: number;
}

/** Below 70% of the pace so far counts as "needs work" (5 of 7 is fine, 3 of 5 is not). */
const BEHIND = 0.7;

export function markedRow(h: Habit, marks: Marks, p: Period, today: Date): MarkedRow {
  const t = iso(today);
  const days = periodDays(p, today);
  const past = days.filter((d) => d <= t);
  const markedToday = has(marks, h, t);
  // Days that count toward the pace: the ones before today, plus today once it is marked.
  const elapsed = past.length - (markedToday ? 0 : 1);
  const doneDays = past.filter((d) => has(marks, h, d)).length;

  if (p === "today") {
    return { dots: [markedToday], done: markedToday ? 1 : 0, target: 1, needsWork: false, score: 0 };
  }

  let dots: boolean[];
  let done: number;
  let target: number;
  let pace: number;
  if (h.rhythm === "weekly") {
    const weeks = chunkWeeks(days);
    const pastWeeks = weeks.filter((w) => w[0] <= t);
    dots = [];
    done = pastWeeks.filter((w) => w.some((d) => has(marks, h, d))).length;
    target = weeks.length;
    // The current week only counts once it is done.
    const thisWeekDone = pastWeeks.length > 0 && pastWeeks[pastWeeks.length - 1].some((d) => has(marks, h, d));
    pace = pastWeeks.length - (thisWeekDone ? 0 : 1);
  } else {
    const perDay = h.goal / 7;
    dots = p === "week" ? days.map((d) => has(marks, h, d)) : [];
    done = doneDays;
    target = Math.round(perDay * days.length);
    pace = perDay * Math.max(0, elapsed);
  }
  const needsWork = pace > 0 && done < pace * BEHIND;
  return { dots, done, target, needsWork, score: pace > 0 ? (pace - done) / pace : 0 };
}

function chunkWeeks(days: string[]): string[][] {
  const out: string[][] = [];
  for (const d of days) {
    const [y, m, dd] = d.split("-").map(Number);
    const isMonday = new Date(y, m - 1, dd).getDay() === 1;
    if (isMonday || out.length === 0) out.push([]);
    out[out.length - 1].push(d);
  }
  return out;
}

export const matchesTargets = (targets: string[], r: UsageRow): boolean =>
  (r.domain !== "" && targets.includes(r.domain)) || targets.includes(r.app);

/** Minutes per day for the habit, keyed by day. */
function minutesByDay(h: Habit, usage: UsageRow[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const r of usage) if (matchesTargets(h.targets, r)) m.set(r.day, (m.get(r.day) ?? 0) + r.seconds / 60);
  return m;
}

export interface MeasuredRow {
  minutes: number;
  perDay: number;
  prevPerDay: number;
  /** 0–1, for the thin bar. */
  share: number;
  needsWork: boolean;
  score: number;
}

export function measuredRow(h: Habit, usage: UsageRow[], p: Period, today: Date): MeasuredRow {
  const t = iso(today);
  const byDay = minutesByDay(h, usage);
  const past = periodDays(p, today).filter((d) => d <= t);
  const prev = previousDays(p, today);
  const minutes = Math.round(past.reduce((s, d) => s + (byDay.get(d) ?? 0), 0));
  const perDay = minutes / past.length;
  const prevPerDay = prev.reduce((s, d) => s + (byDay.get(d) ?? 0), 0) / prev.length;
  const limit = h.limit_min ?? 0;
  let needsWork = false;
  let score = 0;
  let share = 0;
  const rel = (a: number, b: number) => (a - b) / Math.max(b, 1);
  if (h.direction === "less") {
    needsWork = minutes > 0 && perDay > prevPerDay;
    score = rel(perDay, prevPerDay);
    share = perDay / Math.max(perDay, prevPerDay, 1);
  } else if (h.direction === "more") {
    needsWork = perDay < prevPerDay;
    score = rel(prevPerDay, perDay);
    share = perDay / Math.max(perDay, prevPerDay, 1);
  } else if (h.direction === "limit") {
    const over = past.filter((d) => (byDay.get(d) ?? 0) > limit).length;
    needsWork = p === "week" ? over > 1 : perDay > limit;
    score = p === "week" ? over / 7 : rel(perDay, limit);
    share = Math.min(1, perDay / Math.max(limit, 1));
  }
  return { minutes, perDay, prevPerDay, share: Math.min(1, share), needsWork, score };
}

export function topSentence(rows: { name: string; needsWork: boolean; score: number }[]): {
  work: string[];
  well: string | null;
} {
  const work = rows
    .filter((r) => r.needsWork)
    .sort((a, b) => b.score - a.score)
    .slice(0, 2)
    .map((r) => r.name);
  const ok = rows.filter((r) => !r.needsWork).sort((a, b) => a.score - b.score);
  return { work, well: ok[0]?.name ?? null };
}

export function streak(h: Habit, marks: Marks, today: Date): number {
  if (h.rhythm === "weekly") {
    const weekDone = (monday: Date) => range(monday, 7).some((d) => has(marks, h, d));
    let monday = mondayOf(today);
    if (!weekDone(monday)) monday = addDays(monday, -7);
    let n = 0;
    while (weekDone(monday)) {
      n++;
      monday = addDays(monday, -7);
    }
    return n;
  }
  let day = has(marks, h, iso(today)) ? today : addDays(today, -1);
  let n = 0;
  while (has(marks, h, iso(day))) {
    n++;
    day = addDays(day, -1);
  }
  return n;
}

/** Longest run ever, same daily/weekly rules as `streak`. */
export function bestStreak(h: Habit, marks: Marks, today: Date): number {
  const prefix = `${h.id}:`;
  const first = [...marks].filter((k) => k.startsWith(prefix)).map((k) => k.slice(prefix.length)).sort()[0];
  if (!first) return 0;
  const [y, m, d] = first.split("-").map(Number);
  const weekly = h.rhythm === "weekly";
  const step = weekly ? 7 : 1;
  const done = (from: Date) => range(from, step).some((day) => has(marks, h, day));
  const last = weekly ? mondayOf(today) : today;
  let at = weekly ? mondayOf(new Date(y, m - 1, d)) : new Date(y, m - 1, d);
  let run = 0;
  let best = 0;
  for (; iso(at) <= iso(last); at = addDays(at, step)) {
    run = done(at) ? run + 1 : 0;
    best = Math.max(best, run);
  }
  return best;
}

export interface Trend {
  points: { label: string; value: number }[];
  avg: number | null;
  lately: number | null;
  before: number | null;
  good: boolean;
  sentence: string;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function buckets(r: TrendRange, today: Date): { label: string; days: string[] }[] {
  if (r === "year") {
    return Array.from({ length: 12 }, (_, i) => {
      const first = new Date(today.getFullYear(), today.getMonth() - 11 + i, 1);
      return {
        label: `${MONTHS[first.getMonth()]} ${first.getFullYear()}`,
        days: range(first, daysInMonth(first.getFullYear(), first.getMonth())),
      };
    });
  }
  const n = r === "12w" ? 12 : 26;
  return Array.from({ length: n }, (_, i) => {
    const monday = addDays(mondayOf(today), -7 * (n - 1 - i));
    return { label: `week of ${MONTHS[monday.getMonth()]} ${monday.getDate()}`, days: range(monday, 7) };
  });
}

export function trend(h: Habit, marks: Marks, usage: UsageRow[], r: TrendRange, today: Date): Trend {
  const t = iso(today);
  const bs = buckets(r, today);
  const byDay = minutesByDay(h, usage);
  const measured = h.kind === "measured";
  let any = false;
  const points = bs.map((b) => {
    const past = b.days.filter((d) => d <= t);
    if (measured) {
      const mins = past.reduce((s, d) => s + (byDay.get(d) ?? 0), 0);
      if (mins > 0) any = true;
      return { label: b.label, value: Math.round(mins / Math.max(past.length, 1)) };
    }
    const n = past.filter((d) => has(marks, h, d)).length;
    if (n > 0) any = true;
    // Year view: per-month counts become "per week" so all ranges read the same.
    const value = r === "year" ? Math.round((n / (b.days.length / 7)) * 10) / 10 : n;
    return { label: b.label, value };
  });
  if (!any) return { points, avg: null, lately: null, before: null, good: true, sentence: "No data yet." };

  const values = points.map((p) => p.value);
  const cut = values.length - Math.round(values.length / 3);
  const lately = mean(values.slice(cut));
  const before = mean(values.slice(0, cut));
  const avg = mean(values);
  const unit = measured ? "min a day" : h.rhythm === "weekly" ? "times a week" : "days a week";
  const fmt = (v: number) => (measured ? String(Math.round(v)) : v.toFixed(1));

  let good: boolean;
  let sentence: string;
  if (h.direction === "limit") {
    const limit = h.limit_min ?? 0;
    good = lately <= limit;
    sentence = `${good ? "Under" : "Over"} your limit: ${fmt(lately)} ${unit}.`;
  } else {
    const less = h.direction === "less";
    good = less ? lately <= before : lately >= before;
    const steady = measured ? Math.abs(lately - before) < Math.max(2, before * 0.1) : Math.abs(lately - before) < 0.3;
    sentence = steady
      ? `Steady at about ${fmt(avg)} ${unit}.`
      : `${lately > before ? "Up" : "Down"}. ${fmt(lately)} ${unit} lately, from ${fmt(before)}.`;
  }
  return { points, avg, lately, before, good, sentence };
}
