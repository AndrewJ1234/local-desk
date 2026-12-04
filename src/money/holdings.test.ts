import { describe, expect, it } from "vitest";
import type { Trade } from "../lib/api";
import { holdings } from "./holdings";

let n = 0;
const t = (at: string, kind: "buy" | "sell", ticker: string, shares: number, price: number): Trade => ({
  id: ++n,
  at,
  kind,
  ticker,
  shares_e4: shares * 1e4,
  price_cents: price * 100,
  account: "",
});

describe("holdings", () => {
  it("average cost: buy 10 at 100, buy 10 at 200, sell 5 at 180; price now 210", () => {
    const h = holdings(
      [
        t("2026-03-01 10:00", "buy", "AAPL", 10, 100),
        t("2026-09-01 10:00", "sell", "AAPL", 5, 180),
        t("2026-06-01 10:00", "buy", "AAPL", 10, 200),
      ],
      { AAPL: 21000 },
    );
    const a = h.rows[0];
    expect(a.shares).toBe(15);
    expect(a.costCents).toBe(225000); // 15 × 150
    expect(a.realisedCents).toBe(15000); // 5 × (180 − 150)
    expect(a.valueCents).toBe(315000);
    expect(a.gainCents).toBe(315000 - 225000 + 15000);
    expect(a.trades.map((x) => x.at)).toEqual(["2026-09-01 10:00", "2026-06-01 10:00", "2026-03-01 10:00"]);
    expect(h.totalCents).toBe(315000);
    expect(h.gainCents).toBe(105000);
    expect(h.gainPct).toBeCloseTo((105000 / 300000) * 100); // paid for buys: 1000 + 2000
  });
  it("sold to zero stays, at the bottom; no price is left out of the total", () => {
    const h = holdings(
      [
        t("2026-01-01 09:00", "buy", "TSLA", 2, 300),
        t("2026-02-01 09:00", "sell", "TSLA", 2, 250),
        t("2026-01-05 09:00", "buy", "SOFI", 10, 9),
        t("2026-01-06 09:00", "buy", "VOO", 1, 500),
      ],
      { VOO: 54000 },
    );
    expect(h.rows.map((r) => r.ticker)).toEqual(["VOO", "SOFI", "TSLA"]);
    expect(h.rows[1].valueCents).toBeNull();
    expect(h.rows[2]).toMatchObject({ shares: 0, gainCents: -10000 });
    expect(h.totalCents).toBe(54000);
    expect(h.missingPrices).toEqual(["SOFI"]);
  });
});
