import { describe, expect, it } from "vitest";
import { aroundNode, radius } from "./graph";
import type { Graph } from "../lib/api";

const node = (id: string) => ({ id, label: id, kind: "note" as const, path: null, line: null, degree: 0 });
// a — b — c — d — e (a chain), plus x alone
const chain: Graph = {
  nodes: ["a", "b", "c", "d", "e", "x"].map(node),
  edges: [
    { source: "a", target: "b", kind: "link" },
    { source: "c", target: "b", kind: "tag" },
    { source: "c", target: "d", kind: "similar" },
    { source: "d", target: "e", kind: "link" },
  ],
};
const ids = (g: Graph) => g.nodes.map((n) => n.id).sort();

describe("aroundNode", () => {
  it("one hop follows edges both ways", () => {
    expect(ids(aroundNode(chain, "c", 1))).toEqual(["b", "c", "d"]);
  });
  it("two hops reach further and keep only edges between kept nodes", () => {
    const g = aroundNode(chain, "c", 2);
    expect(ids(g)).toEqual(["a", "b", "c", "d", "e"]);
    expect(aroundNode(chain, "c", 1).edges).toHaveLength(2);
  });
  it("an unknown id gives an empty graph", () => {
    expect(aroundNode(chain, "zz", 2)).toEqual({ nodes: [], edges: [] });
  });
});

describe("radius", () => {
  it("grows with connections and is capped", () => {
    expect(radius(0)).toBe(4);
    expect(radius(4)).toBeCloseTo(8.4);
    expect(radius(100)).toBe(18);
  });
});
