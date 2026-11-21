import type { Connections, Hit } from "../lib/api";
import { isDailyPath } from "./daily";

export interface Row {
  hit: Hit;
  group: "links" | "similar";
  reason?: string;
  /** False for a daily note: its title is already the date. A capture in it keeps its date. */
  dated: boolean;
}

/** Backlinks first, then similar thoughts that are not already backlinks. */
export function connectionRows(c: Connections): Row[] {
  const key = (h: Hit) => `${h.path}:${h.line}`;
  const linked = new Set(c.links_in.map(key));
  const dated = (h: Hit) => !(h.kind === "note" && isDailyPath(h.path));
  return [
    ...c.links_in.map((hit): Row => ({ hit, group: "links", dated: dated(hit) })),
    ...c.similar
      .filter((s) => !linked.has(key(s)))
      .map(({ shared, ...hit }): Row => ({ hit, group: "similar", reason: `shares: ${shared.join(", ")}`, dated: dated(hit) })),
  ];
}
