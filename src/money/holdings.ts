// Holdings maths (spec step 5 part 2 §3): average cost, realised + unrealised gain. Pure.
import type { Trade } from "../lib/api";

export interface Holding {
  ticker: string;
  shares: number;
  /** What the shares still held cost, at average cost. */
  costCents: number;
  realisedCents: number;
  /** null = no price yet. */
  valueCents: number | null;
  gainCents: number;
  /** Newest first. */
  trades: Trade[];
}

export function holdings(trades: Trade[], prices: Record<string, number>) {
  const by = new Map<string, Holding & { e4: number; paid: number }>();
  for (const t of [...trades].sort((a, b) => a.at.localeCompare(b.at) || a.id - b.id)) {
    let h = by.get(t.ticker);
    if (!h) {
      h = { ticker: t.ticker, shares: 0, e4: 0, costCents: 0, realisedCents: 0, valueCents: null, gainCents: 0, trades: [], paid: 0 };
      by.set(t.ticker, h);
    }
    h.trades.unshift(t);
    const cost = (t.shares_e4 * t.price_cents) / 1e4;
    if (t.kind === "buy") {
      h.e4 += t.shares_e4;
      h.costCents += cost;
      h.paid += cost;
    } else if (h.e4 > 0) {
      const avgCost = (h.costCents * t.shares_e4) / h.e4;
      h.realisedCents += cost - avgCost;
      h.costCents -= avgCost;
      h.e4 -= t.shares_e4;
    }
  }
  const rows = [...by.values()].map(({ e4, paid, ...h }) => {
    const price = prices[h.ticker];
    const valueCents = e4 === 0 ? 0 : price === undefined ? null : Math.round((e4 * price) / 1e4);
    const costCents = Math.round(h.costCents);
    const realisedCents = Math.round(h.realisedCents);
    return {
      row: { ...h, shares: e4 / 1e4, costCents, realisedCents, valueCents, gainCents: (valueCents ?? costCents) - costCents + realisedCents },
      paid,
    };
  });
  // Held with a value first (largest first), then held with no price, then sold out.
  const rank = (h: Holding) => (h.shares === 0 ? 2 : h.valueCents === null ? 1 : 0);
  rows.sort((a, b) => rank(a.row) - rank(b.row) || (b.row.valueCents ?? 0) - (a.row.valueCents ?? 0));
  const priced = rows.filter((r) => r.row.valueCents !== null);
  const gainCents = priced.reduce((s, r) => s + r.row.gainCents, 0);
  const paid = priced.reduce((s, r) => s + r.paid, 0);
  return {
    rows: rows.map((r) => r.row),
    totalCents: priced.reduce((s, r) => s + (r.row.valueCents ?? 0), 0),
    gainCents,
    gainPct: paid ? (gainCents / paid) * 100 : 0,
    missingPrices: rows.filter((r) => r.row.valueCents === null).map((r) => r.row.ticker),
  };
}
