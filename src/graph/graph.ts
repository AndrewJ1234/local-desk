import type { Graph } from "../lib/api";

/** The part of `g` within `hops` edges of `id` (edges followed both ways). */
export function aroundNode(g: Graph, id: string, hops: number): Graph {
  if (!g.nodes.some((n) => n.id === id)) return { nodes: [], edges: [] };
  const near = new Map<string, string[]>();
  for (const e of g.edges) {
    near.set(e.source, [...(near.get(e.source) ?? []), e.target]);
    near.set(e.target, [...(near.get(e.target) ?? []), e.source]);
  }
  const kept = new Set([id]);
  let frontier = [id];
  for (let i = 0; i < hops; i++) {
    frontier = frontier.flatMap((n) => near.get(n) ?? []).filter((n) => !kept.has(n));
    frontier.forEach((n) => kept.add(n));
  }
  return {
    nodes: g.nodes.filter((n) => kept.has(n.id)),
    edges: g.edges.filter((e) => kept.has(e.source) && kept.has(e.target)),
  };
}

/** Dot size: subjects that come back often grow, up to a cap. */
export function radius(degree: number): number {
  return Math.min(18, 4 + 2.2 * Math.sqrt(degree));
}
