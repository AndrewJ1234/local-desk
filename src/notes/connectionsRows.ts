import type { Connections, Hit } from "../lib/api";

export interface Row {
  hit: Hit;
  group: "links" | "similar";
  reason?: string;
}

/** Backlinks first, then similar thoughts that are not already backlinks. */
export function connectionRows(c: Connections): Row[] {
  const key = (h: Hit) => `${h.path}:${h.line}`;
  const linked = new Set(c.links_in.map(key));
  return [
    ...c.links_in.map((hit): Row => ({ hit, group: "links" })),
    ...c.similar
      .filter((s) => !linked.has(key(s)))
      .map(({ shared, ...hit }): Row => ({ hit, group: "similar", reason: `shares: ${shared.join(", ")}` })),
  ];
}
