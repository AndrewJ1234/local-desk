/** `YYYY-MM-DD` for a path ending in `/daily/YYYY-MM-DD.md`, else null. */
export function isDailyPath(path: string): string | null {
  return /\/daily\/(\d{4}-\d{2}-\d{2})\.md$/.exec(path)?.[1] ?? null;
}

/** The nearest existing daily page before (-1) or after (1) `current`; null at the ends. */
export function adjacentDaily(paths: string[], current: string, dir: -1 | 1): string | null {
  const day = isDailyPath(current);
  if (!day) return null;
  const pages = paths
    .map((p) => ({ p, d: isDailyPath(p) }))
    .filter((x): x is { p: string; d: string } => x.d !== null && (dir < 0 ? x.d < day : x.d > day))
    .sort((a, b) => (dir < 0 ? b.d.localeCompare(a.d) : a.d.localeCompare(b.d)));
  return pages[0]?.p ?? null;
}
