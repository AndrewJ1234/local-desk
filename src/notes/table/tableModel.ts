import type { TableRow } from "../../lib/api";

export type Column = { key: string; label: string };
export type View = { folder: string | null; status: string | null; text: string; sort: { key: string; desc: boolean } };
export const DEFAULT_VIEW: View = { folder: null, status: null, text: "", sort: { key: "edited", desc: true } };

const cmp = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });

/** The `max` most-used property keys (case-insensitive, ties by first appearance), shown in first-appearance order. */
export function columns(rows: TableRow[], max = 8): Column[] {
  const seen = new Map<string, { label: string; n: number }>();
  for (const r of rows) {
    const inRow = new Set<string>();
    for (const [k] of r.props) {
      const key = k.toLowerCase();
      if (inRow.has(key)) continue;
      inRow.add(key);
      const e = seen.get(key);
      if (e) e.n++;
      else seen.set(key, { label: k, n: 1 });
    }
  }
  // Map keeps insertion order and sort is stable, so ties stay in first-appearance order.
  const all = [...seen];
  const top = new Set([...all].sort((a, b) => b[1].n - a[1].n).slice(0, max).map(([key]) => key));
  return all.filter(([key]) => top.has(key)).map(([key, { label }]) => ({ key, label }));
}

export const cell = (row: TableRow, key: string): string =>
  row.props.find(([k]) => k.toLowerCase() === key.toLowerCase())?.[1] ?? "";

export const noteName = (row: TableRow): string => (row.rel.split("/").pop() ?? row.rel).replace(/\.md$/, "");

export const folders = (rows: TableRow[]): string[] =>
  [...new Set(rows.map((r) => r.folder))].sort((a, b) => (a === "" ? -1 : b === "" ? 1 : cmp(a, b)));

export function statusValues(rows: TableRow[]): string[] | null {
  if (!rows.some((r) => r.props.some(([k]) => k.toLowerCase() === "status"))) return null;
  return [...new Set(rows.map((r) => cell(r, "status")).filter(Boolean))].sort(cmp);
}

export function applyView(rows: TableRow[], cols: Column[], v: View): TableRow[] {
  const q = v.text.toLowerCase();
  const out = rows.filter(
    (r) =>
      (v.folder === null || r.folder === v.folder) &&
      (v.status === null || cell(r, "status").toLowerCase() === v.status.toLowerCase()) &&
      (!q || noteName(r).toLowerCase().includes(q) || cols.some((c) => cell(r, c.key).toLowerCase().includes(q))),
  );
  const { key, desc } = v.sort;
  const dir = desc ? -1 : 1;
  return out.sort((a, b) => {
    if (key === "edited") return dir * (a.modified_ms - b.modified_ms);
    const x = key === "name" ? noteName(a) : cell(a, key);
    const y = key === "name" ? noteName(b) : cell(b, key);
    if (!x || !y) return x === y ? 0 : x ? -1 : 1; // empties last either way
    return dir * cmp(x, y);
  });
}

export const nextSort = (cur: View["sort"], key: string): View["sort"] =>
  cur.key === key ? { key, desc: !cur.desc } : { key, desc: key === "edited" };

export const clampIndex = (i: number, len: number): number => (len === 0 ? -1 : Math.max(0, Math.min(i, len - 1)));
