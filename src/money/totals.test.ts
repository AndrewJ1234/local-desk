import { describe, expect, it } from "vitest";
import type { MoneyEntry } from "../lib/api";
import { prevMonthRange, summarise, vsLastMonth } from "./totals";

const e = (id: number, day: string, cents: number, account: string): MoneyEntry => ({
  id,
  day,
  time: "09:00",
  item: "x",
  cents,
  account,
  owed_by: "",
});

describe("summarise", () => {
  it("total, per account in list order (no account last), days newest first", () => {
    const s = summarise(
      [e(3, "2026-11-07", 1800, "Amex"), e(2, "2026-11-03", 500, ""), e(1, "2026-11-03", 2340, "Chase")],
      ["Chase", "Amex", "Discover"],
    );
    expect(s.total).toBe(4640);
    expect(s.byAccount).toEqual([
      ["Chase", 2340],
      ["Amex", 1800],
      ["No account", 500],
    ]);
    expect(s.days.map(([d, es]) => [d, es.map((x) => x.id)])).toEqual([
      ["2026-11-07", [3]],
      ["2026-11-03", [2, 1]],
    ]);
  });
  it("an old account name not in the list still shows", () => {
    expect(summarise([e(1, "2026-11-01", 100, "Old card")], []).byAccount).toEqual([["Old card", 100]]);
  });
});

describe("vsLastMonth", () => {
  it("null when last month is 0", () => expect(vsLastMonth(500, 0)).toBeNull());
  it("up, rounded to whole percent", () => expect(vsLastMonth(11200, 10000)).toEqual({ pct: 12, up: true }));
  it("down", () => expect(vsLastMonth(9200, 10000)).toEqual({ pct: 8, up: false }));
  it("rounds", () => expect(vsLastMonth(10049, 10000)).toEqual({ pct: 0, up: true }));
});

describe("prevMonthRange", () => {
  const d = (y: number, m: number, day: number) => new Date(y, m - 1, day);
  it("current month: day 1..today of previous month", () =>
    expect(prevMonthRange(d(2026, 12, 1), d(2026, 12, 3))).toEqual({ from: "2026-11-01", to: "2026-11-03" }));
  it("clamps to previous month length", () => {
    expect(prevMonthRange(d(2026, 3, 1), d(2026, 3, 31))).toEqual({ from: "2026-02-01", to: "2026-02-28" });
    expect(prevMonthRange(d(2028, 3, 1), d(2028, 3, 31))).toEqual({ from: "2028-02-01", to: "2028-02-29" });
  });
  it("January goes to December of the previous year", () =>
    expect(prevMonthRange(d(2027, 1, 1), d(2027, 1, 15))).toEqual({ from: "2026-12-01", to: "2026-12-15" }));
  it("past month: whole previous month", () =>
    expect(prevMonthRange(d(2026, 11, 1), d(2026, 12, 3))).toEqual({ from: "2026-10-01", to: "2026-10-31" }));
});
