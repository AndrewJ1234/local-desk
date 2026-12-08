import { describe, expect, it } from "vitest";
import type { Capture, Habit, NoteMeta, Price, Trade } from "../lib/api";
import { age, changePct, dayTimeline, habitsToday, habitsWeek, heldStocks, marketClosed, portfolioPct } from "./cards";

const trade = (id: number, ticker: string, kind: "buy" | "sell", shares: number): Trade => ({
  id, at: `2026-01-0${id}`, kind, ticker, shares_e4: shares * 1e4, price_cents: 10000, account: "A",
});
const price = (ticker: string, cents: number, prev: number | null): Price => ({ ticker, cents, prev_cents: prev, fetched_at: "" });
const habit = (id: number, p: Partial<Habit> = {}): Habit => ({
  id, name: `H${id}`, note: "", kind: "marked", rhythm: "daily", goal: 7,
  direction: null, limit_min: null, targets: [], archived: false, ...p,
});

describe("changePct", () => {
  it("computes percent", () => expect(changePct(10150, 10000)).toBe(1.5));
  it("null without previous close", () => {
    expect(changePct(10150, null)).toBeNull();
    expect(changePct(10150, 0)).toBeNull();
  });
});

describe("age", () => {
  const now = 1_000_000_000_000;
  const ago = (s: number) => now / 1000 - s;
  it("buckets", () => {
    expect(age(ago(30), now)).toBe("now");
    expect(age(ago(25 * 60), now)).toBe("25m");
    expect(age(ago(3600), now)).toBe("1h");
    expect(age(ago(2 * 86400), now)).toBe("2d");
    expect(age(null, now)).toBe("");
  });
});

describe("portfolioPct", () => {
  it("weights each holding by its value and skips ones without a previous close", () => {
    // VOO 2 × $101.50 (was $100), AAPL 1 × $5 (was $10), NVDA has no previous close.
    const trades = [trade(1, "VOO", "buy", 2), trade(2, "AAPL", "buy", 1), trade(3, "NVDA", "buy", 1)];
    const prices = [price("VOO", 10150, 10000), price("AAPL", 500, 1000), price("NVDA", 700, null)];
    expect(portfolioPct(trades, prices)).toBeCloseTo(((20300 + 500 - 21000) / 21000) * 100);
  });
  it("is null with nothing priced", () => {
    expect(portfolioPct([trade(1, "VOO", "buy", 1)], [price("VOO", 100, null)])).toBeNull();
  });
});

describe("heldStocks", () => {
  it("drops sold-out and unpriced tickers, sorts by ticker", () => {
    const trades = [trade(1, "VOO", "buy", 2), trade(2, "AAPL", "buy", 1), trade(3, "AAPL", "sell", 1), trade(4, "NVDA", "buy", 1), trade(5, "ABC", "buy", 1)];
    const prices = [price("VOO", 10150, 10000), price("AAPL", 500, 500), price("NVDA", 700, null)];
    expect(heldStocks(trades, prices)).toEqual([
      { ticker: "NVDA", cents: 700, pct: null },
      { ticker: "VOO", cents: 10150, pct: 1.5 },
    ]);
  });
});

describe("marketClosed", () => {
  // November: New York is UTC-5.
  it("open on a weekday at noon", () => expect(marketClosed(new Date("2026-11-16T17:00:00Z"))).toBe(false));
  it("closed before 9:30 and from 16:00", () => {
    expect(marketClosed(new Date("2026-11-16T14:29:00Z"))).toBe(true);
    expect(marketClosed(new Date("2026-11-16T14:30:00Z"))).toBe(false);
    expect(marketClosed(new Date("2026-11-16T21:00:00Z"))).toBe(true);
  });
  it("closed on Sunday", () => expect(marketClosed(new Date("2026-11-15T17:00:00Z"))).toBe(true));
});

describe("habitsToday", () => {
  it("counts marked, active habits done today", () => {
    const today = new Date(2026, 10, 15);
    const hs = [habit(1), habit(2), habit(3, { kind: "measured" }), habit(4, { archived: true })];
    const r = habitsToday(hs, new Set(["1:2026-11-15", "4:2026-11-15"]), today);
    expect(r.rows.map((x) => [x.h.id, x.done])).toEqual([[1, true], [2, false]]);
    expect(r.done).toBe(1);
  });
});

describe("dayTimeline", () => {
  const now = new Date(2026, 10, 20, 15, 0);
  const cap = (time: string, text: string, line: number): Capture => ({ time, text, line });
  const note = (rel: string, h: number, m: number, day = 20): NoteMeta =>
    ({ path: `/d/${rel}`, rel, modified_ms: new Date(2026, 10, day, h, m).getTime() });

  it("merges captures and today's notes, newest first, captures first on a tie", () => {
    const rows = dayTimeline(
      [cap("08:30", "milk", 3), cap("14:15", "keycaps", 5)],
      [note("a.md", 9, 5), note("old.md", 9, 0, 19), note("daily/2026-11-20.md", 14, 15)],
      now,
    );
    expect(rows.map((r) => [r.kind, r.time])).toEqual([
      ["capture", "14:15"],
      ["note", "14:15"],
      ["note", "09:05"],
      ["capture", "08:30"],
    ]);
  });

  it("is empty when nothing happened today", () => expect(dayTimeline([], [note("old.md", 9, 0, 19)], now)).toEqual([]));
});

describe("habitsWeek", () => {
  const today = new Date(2026, 0, 10);
  it("counts done habits per day for the last 7 days, oldest first, plus the longest current streak", () => {
    const marks = new Set(["1:2026-01-10", "1:2026-01-09", "1:2026-01-08", "2:2026-01-10", "2:2026-01-04"]);
    const w = habitsWeek([habit(1), habit(2), habit(3, { archived: true })], marks, today);
    expect(w.days).toEqual([1, 0, 0, 0, 1, 1, 2]);
    expect(w.streak).toBe(3);
  });
  it("zeros without habits", () => expect(habitsWeek([], new Set(), today)).toEqual({ days: [0, 0, 0, 0, 0, 0, 0], streak: 0 }));
});
