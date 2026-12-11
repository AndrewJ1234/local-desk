/** Pure layout for the Today schedule: which days a view covers, the hour span, and where event blocks sit. */

export type SchedView = "day" | "week" | "month";

interface Timed {
  start_ms: number;
  end_ms: number;
}

const DAY = 86_400_000;
const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
/** Monday on or before `d`. */
const monday = (d: Date) => addDays(midnight(d), -((d.getDay() + 6) % 7));

/** The days a view shows, each a local midnight: today; this Mon–Sun; or whole weeks covering this month. */
export function viewDays(view: SchedView, now: Date): Date[] {
  if (view === "day") return [midnight(now)];
  if (view === "week") return Array.from({ length: 7 }, (_, i) => addDays(monday(now), i));
  const first = new Date(now.getFullYear(), now.getMonth(), 1);
  const last = new Date(now.getFullYear(), now.getMonth() + 1, 0);
  const start = monday(first);
  const weeks = Math.ceil((Math.round((last.getTime() - start.getTime()) / DAY) + 1) / 7);
  return Array.from({ length: weeks * 7 }, (_, i) => addDays(start, i));
}

/** Hours shown on the grid: 8 am to 6 pm, stretched to fit any event on the given days. */
export function hourSpan(events: Timed[], days: Date[]): [number, number] {
  let lo = 8;
  let hi = 18;
  for (const d of days) {
    const d0 = d.getTime();
    const d1 = addDays(d, 1).getTime();
    for (const e of events) {
      if (e.end_ms <= d0 || e.start_ms >= d1) continue;
      const s = e.start_ms <= d0 ? 0 : (e.start_ms - d0) / 3_600_000;
      const t = e.end_ms >= d1 ? 24 : (e.end_ms - d0) / 3_600_000;
      lo = Math.min(lo, Math.floor(s));
      hi = Math.max(hi, Math.ceil(t));
    }
  }
  return [lo, hi];
}

/** Hours the day view shows: from this hour, 4 hours tall (so at least 3 ahead), kept inside the day. */
export function dayWindow(now: Date): [number, number] {
  const lo = Math.min(now.getHours(), 20);
  return [lo, lo + 4];
}

export interface Block<E> {
  event: E;
  /** Hours from the day's midnight, clipped to the day. */
  start: number;
  end: number;
  /** Side-by-side position among events that overlap it. */
  lane: number;
  lanes: number;
}

/** Timed events on one day between hours `lo` and `hi`, clipped to them and placed in lanes so overlapping events sit side by side. */
export function dayBlocks<E extends Timed>(events: E[], day: Date, lo = 0, hi = 24): Block<E>[] {
  const m = day.getTime();
  const d0 = m + lo * 3_600_000;
  const d1 = m + hi * 3_600_000;
  const hrs = (ms: number) => (Math.min(Math.max(ms, d0), d1) - m) / 3_600_000;
  const list = events
    .filter((e) => e.end_ms > d0 && e.start_ms < d1)
    .sort((a, b) => a.start_ms - b.start_ms || b.end_ms - a.end_ms)
    .map((e) => {
      // A visible height of at least 15 minutes, kept inside the window.
      const start = Math.min(hrs(e.start_ms), hi - 0.25);
      return { event: e, start, end: Math.max(hrs(e.end_ms), start + 0.25), lane: 0, lanes: 1 };
    });

  // Group events whose times chain together, then give each the first free lane in its group.
  let group: Block<E>[] = [];
  let groupEnd = -1;
  const close = () => {
    const n = Math.max(0, ...group.map((b) => b.lane + 1));
    for (const b of group) b.lanes = n;
  };
  for (const b of list) {
    if (b.start >= groupEnd) {
      close();
      group = [];
    }
    const busy = new Set(group.filter((g) => g.end > b.start).map((g) => g.lane));
    while (busy.has(b.lane)) b.lane++;
    group.push(b);
    groupEnd = Math.max(groupEnd, b.end);
  }
  close();
  return list;
}

/** Events touching a day (all-day ones included), in start order. */
export const onDay = <E extends Timed>(events: E[], day: Date) => {
  const d0 = day.getTime();
  const d1 = addDays(day, 1).getTime();
  return events.filter((e) => e.end_ms > d0 && e.start_ms < d1).sort((a, b) => a.start_ms - b.start_ms);
};

/** "9 am", "2:30 pm". */
export const timeText = (d: Date) =>
  `${d.getHours() % 12 || 12}${d.getMinutes() ? `:${String(d.getMinutes()).padStart(2, "0")}` : ""} ${d.getHours() < 12 ? "am" : "pm"}`;
