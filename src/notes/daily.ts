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

const pad = (n: number) => String(n).padStart(2, "0");

/** Daily pages from the same date in earlier years, and the same day one month ago, newest first. */
export function onThisDay(paths: string[], today: Date): { path: string; label: string }[] {
  const y = today.getFullYear();
  const m = today.getMonth() + 1;
  const day = today.getDate();
  const [py, pm] = m === 1 ? [y - 1, 12] : [y, m - 1];
  // A month ago only counts when that month has this day (no Feb 31).
  const monthAgo = day <= new Date(py, pm, 0).getDate() ? `${py}-${pad(pm)}-${pad(day)}` : null;
  const out: { path: string; date: string; label: string }[] = [];
  for (const path of paths) {
    const date = isDailyPath(path);
    if (!date) continue;
    const years = y - Number(date.slice(0, 4));
    if (date === monthAgo) out.push({ path, date, label: "1 month ago" });
    else if (years > 0 && date.slice(4) === `-${pad(m)}-${pad(day)}`)
      out.push({ path, date, label: `${years} year${years === 1 ? "" : "s"} ago` });
  }
  return out.sort((a, b) => b.date.localeCompare(a.date)).map(({ path, label }) => ({ path, label }));
}
