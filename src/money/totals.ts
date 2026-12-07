// Month figures for the Finance view. Entries arrive newest first from Rust.
import type { MoneyEntry } from "../lib/api";
import { iso } from "../habits/stats";

export const NO_ACCOUNT = "No account";

export function summarise(entries: MoneyEntry[], accounts: string[]) {
  const sums = new Map<string, number>();
  const days = new Map<string, MoneyEntry[]>();
  for (const e of entries) {
    const a = e.account || NO_ACCOUNT;
    sums.set(a, (sums.get(a) ?? 0) + e.cents);
    days.set(e.day, [...(days.get(e.day) ?? []), e]);
  }
  const rank = (a: string) => (a === NO_ACCOUNT ? Infinity : accounts.indexOf(a) === -1 ? accounts.length : accounts.indexOf(a));
  return {
    total: entries.reduce((s, e) => s + e.cents, 0),
    byAccount: [...sums].sort((a, b) => rank(a[0]) - rank(b[0])),
    days: [...days],
  };
}

export function vsLastMonth(thisCents: number, lastCents: number): { pct: number; up: boolean } | null {
  if (lastCents === 0) return null;
  return { pct: Math.round((Math.abs(thisCents - lastCents) / lastCents) * 100), up: thisCents >= lastCents };
}

// Previous month's span to compare with `month`: day 1..today (clamped) if `month` is the current month, else all of it.
export function prevMonthRange(month: Date, today: Date): { from: string; to: string } {
  const y = month.getFullYear();
  const m = month.getMonth();
  const last = new Date(y, m, 0).getDate();
  const current = y === today.getFullYear() && m === today.getMonth();
  return {
    from: iso(new Date(y, m - 1, 1)),
    to: iso(new Date(y, m - 1, current ? Math.min(today.getDate(), last) : last)),
  };
}
