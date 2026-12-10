import type * as api from "../lib/api";

export type FeedRow =
  | { kind: "Thought"; time: string; text: string; line: number }
  | { kind: "Spent"; time: string; text: string; cents: number }
  | { kind: "Note"; time: string; text: string; path: string }
  | { kind: "Time"; text: string };

const pad = (n: number) => String(n).padStart(2, "0");

function duration(seconds: number): string {
  const min = Math.floor(seconds / 60);
  if (min < 60) return `${min} min`;
  const m = min % 60;
  return m ? `${Math.floor(min / 60)} h ${m}` : `${min / 60} h`;
}

/** Today's captures, spending, edited notes (newest first), then one row of top app/site time. */
export function dayFeed(i: {
  captures: api.Capture[];
  entries: api.MoneyEntry[];
  notes: api.NoteMeta[];
  usage: api.UsageRow[];
  today: string;
  midnightMs: number;
  dailyPath: string;
}): FeedRow[] {
  const timed: Exclude<FeedRow, { kind: "Time" }>[] = [
    ...i.captures.map((c) => ({ kind: "Thought" as const, time: c.time, text: c.text, line: c.line })),
    ...i.entries
      .filter((e) => e.day === i.today)
      .map((e) => ({ kind: "Spent" as const, time: e.time, text: [e.item, e.account].filter(Boolean).join(" · "), cents: e.cents })),
    ...i.notes
      .filter((n) => n.modified_ms >= i.midnightMs && n.path !== i.dailyPath)
      .map((n) => {
        const d = new Date(n.modified_ms);
        const name = n.path.split("/").pop()!.replace(/\.md$/, "");
        return { kind: "Note" as const, time: `${pad(d.getHours())}:${pad(d.getMinutes())}`, text: name, path: n.path };
      }),
  ];
  timed.sort((a, b) => (a.time < b.time ? 1 : a.time > b.time ? -1 : 0)); // stable: ties keep input order

  const totals = new Map<string, number>();
  for (const u of i.usage) {
    const label = u.domain || u.app;
    totals.set(label, (totals.get(label) ?? 0) + u.seconds);
  }
  const top = [...totals].filter(([, s]) => s >= 60).sort((a, b) => b[1] - a[1]).slice(0, 3);
  const rows: FeedRow[] = timed;
  if (top.length) rows.push({ kind: "Time", text: top.map(([l, s]) => `${l} ${duration(s)}`).join(" · ") });
  return rows;
}
