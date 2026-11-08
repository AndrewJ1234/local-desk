// Month figures for the Finance view. Entries arrive newest first from Rust.
import type { MoneyEntry } from "../lib/api";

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
