import { describe, expect, it } from "vitest";
import type { MoneyEntry } from "../lib/api";
import { summarise } from "./totals";

const e = (id: number, day: string, cents: number, account: string): MoneyEntry => ({
  id,
  day,
  time: "09:00",
  item: "x",
  cents,
  account,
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
