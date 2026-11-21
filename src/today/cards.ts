// Pure helpers for the Today cards.
import type { Capture, Habit, NoteMeta, Price, Trade } from "../lib/api";
import { holdings } from "../money/holdings";
import { markedRow, type Marks } from "../habits/stats";

/** Percent change from the previous close; null when there is no usable previous close. */
export function changePct(cents: number, prev: number | null): number | null {
  return prev ? ((cents - prev) / prev) * 100 : null;
}

/** "now", "25m", "1h", "2d"; "" when the time is unknown. */
export function age(publishedSec: number | null, nowMs: number): string {
  if (publishedSec === null) return "";
  const min = Math.max(0, Math.floor((nowMs / 1000 - publishedSec) / 60));
  if (min < 1) return "now";
  if (min < 60) return `${min}m`;
  if (min < 24 * 60) return `${Math.floor(min / 60)}h`;
  return `${Math.floor(min / (24 * 60))}d`;
}

/** Tickers still held (shares > 0) that have a price, sorted by ticker. */
export function heldStocks(trades: Trade[], prices: Price[]) {
  const cents = Object.fromEntries(prices.map((p) => [p.ticker, p.cents]));
  return holdings(trades, cents)
    .rows.filter((h) => h.shares > 0)
    .flatMap((h) => {
      const p = prices.find((x) => x.ticker === h.ticker);
      return p ? [{ ticker: h.ticker, cents: p.cents, pct: changePct(p.cents, p.prev_cents) }] : [];
    })
    .sort((a, b) => a.ticker.localeCompare(b.ticker));
}

/** US stock market closed: weekend or outside 9:30-16:00 New York time. Holidays are not known. */
export function marketClosed(date: Date): boolean {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: "America/New_York",
      weekday: "short",
      hour: "numeric",
      minute: "numeric",
      hourCycle: "h23",
    })
      .formatToParts(date)
      .map((p) => [p.type, p.value]),
  );
  const min = Number(parts.hour) * 60 + Number(parts.minute);
  return parts.weekday === "Sat" || parts.weekday === "Sun" || min < 9 * 60 + 30 || min >= 16 * 60;
}

/** Marked, active habits with whether each is done today. */
export function habitsToday(habits: Habit[], marks: Marks, today: Date) {
  const rows = habits
    .filter((h) => h.kind === "marked" && !h.archived)
    .map((h) => ({ h, done: markedRow(h, marks, "today", today).done === 1 }));
  return { rows, done: rows.filter((r) => r.done).length };
}

export type DayRow = { kind: "capture"; time: string; c: Capture } | { kind: "note"; time: string; n: NoteMeta };

const hhmm = (d: Date) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;

/** "Your day": today's captures and today's changed notes in one list, newest first. On the same minute a capture comes first. */
export function dayTimeline(captures: Capture[], notes: NoteMeta[], now: Date): DayRow[] {
  const day = now.toDateString();
  const rows: DayRow[] = [
    ...captures.map((c) => ({ kind: "capture" as const, time: c.time, c })),
    ...notes
      .filter((n) => new Date(n.modified_ms).toDateString() === day)
      .map((n) => ({ kind: "note" as const, time: hhmm(new Date(n.modified_ms)), n })),
  ];
  // Stable sort: captures stay before notes, and in file order, when the minute is the same.
  return rows.reverse().sort((a, b) => b.time.localeCompare(a.time) || (a.kind === b.kind ? 0 : a.kind === "capture" ? -1 : 1));
}
