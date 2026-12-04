import { defaultFilter } from "cmdk";
import type { FileHit } from "../lib/api";

export const MAX_RESULTS = 200;

/** Fuzzy-match `query` against file names (and, less strongly, paths); best first, top `limit`. */
export function rankFiles(hits: FileHit[], query: string, limit = MAX_RESULTS): FileHit[] {
  const q = query.trim();
  if (!q) return [];
  return hits
    .map((h) => ({
      h,
      score: Math.max(defaultFilter(h.rel.split("/").pop()!, q), defaultFilter(h.rel, q) * 0.5),
    }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((x) => x.h);
}
