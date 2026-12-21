import type { TableRow } from "../../lib/api";
import { findTags } from "../links";
import { wordStats } from "../wordCount";

export type Column = { key: string; label: string };
// hidden: column keys the owner turned off (Name is always shown).
export type View = { folder: string | null; status: string | null; text: string; sort: { key: string; desc: boolean }; hidden: string[] };
export const DEFAULT_VIEW: View = { folder: null, status: null, text: "", sort: { key: "edited", desc: true }, hidden: [] };
export type SavedView = { name: string; view: View };
export const VIEWS_KEY = "notesViews";

/** Saved views from localStorage JSON; "All" always first, bad entries dropped. */
export function parseViews(json: string | null): SavedView[] {
  let list: unknown;
  try {
    list = JSON.parse(json ?? "[]");
  } catch {
    list = [];
  }
  const ok = (Array.isArray(list) ? list : []).filter(
    (v): v is SavedView => typeof v?.name === "string" && v.name.trim() !== "" && typeof v.view === "object" && v.view !== null,
  );
  const views = ok.map((v) => ({ name: v.name, view: { ...DEFAULT_VIEW, ...v.view, hidden: Array.isArray(v.view.hidden) ? v.view.hidden : [] } }));
  return views[0]?.name === "All" ? views : [{ name: "All", view: DEFAULT_VIEW }, ...views.filter((v) => v.name !== "All")];
}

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
  seen.delete("tags"); // shown as the built-in Tags column
  const all = [...seen];
  const top = new Set([...all].sort((a, b) => b[1].n - a[1].n).slice(0, max).map(([key]) => key));
  return all.filter(([key]) => top.has(key)).map(([key, { label }]) => ({ key, label }));
}

export const cell = (row: TableRow, key: string): string =>
  row.props.find(([k]) => k.toLowerCase() === key.toLowerCase())?.[1] ?? "";

export const noteName = (row: TableRow): string => (row.rel.split("/").pop() ?? row.rel).replace(/\.md$/, "");

const FRONTMATTER = /^\uFEFF?---\r?\n[\s\S]*?\r?\n---[ \t]*(\r?\n|$)/;

// Rows are replaced on every reload, so caching per row object never goes stale.
// ponytail: counts cover the first 64 KB the backend sends; read whole files if long notes matter.
const derived = new WeakMap<TableRow, { tags: string[]; words: number }>();
function derive(row: TableRow) {
  let d = derived.get(row);
  if (!d) {
    const fm = cell(row, "tags").split(",").map((t) => t.trim().replace(/^#/, "").toLowerCase());
    const body = findTags(row.text.replace(FRONTMATTER, "")).map((t) => t.tag.replace(/^#/, ""));
    d = { tags: [...new Set([...fm, ...body].filter(Boolean))], words: wordStats(row.text).words };
    derived.set(row, d);
  }
  return d;
}

/** Frontmatter `tags` (comma list) plus body `#tags`: lowercased, deduped, no `#`. */
export const rowTags = (row: TableRow): string[] => derive(row).tags;
export const rowWords = (row: TableRow): number => derive(row).words;

/** "Untitled", then "Untitled 2", … : the first name no note directly in `folder` (default: top level) uses. */
export function nextUntitled(rows: TableRow[], skip = 0, folder = ""): string {
  const used = new Set(rows.filter((r) => r.folder === folder).map((r) => noteName(r).toLowerCase()));
  for (let n = 1 + skip; ; n++) {
    const name = n === 1 ? "Untitled" : `Untitled ${n}`;
    if (!used.has(name.toLowerCase())) return name;
  }
}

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
      (!q || noteName(r).toLowerCase().includes(q) || rowTags(r).some((t) => t.includes(q)) || cols.some((c) => cell(r, c.key).toLowerCase().includes(q))),
  );
  const { key, desc } = v.sort;
  const dir = desc ? -1 : 1;
  return out.sort((a, b) => {
    if (key === "edited") return dir * (a.modified_ms - b.modified_ms);
    if (key === "words") return dir * (rowWords(a) - rowWords(b));
    const val = (r: TableRow) => (key === "name" ? noteName(r) : key === "folder" ? r.folder : key === "tags" ? rowTags(r).join(", ") : cell(r, key));
    const x = val(a);
    const y = val(b);
    if (!x || !y) return x === y ? 0 : x ? -1 : 1; // empties last either way
    return dir * cmp(x, y);
  });
}

export const nextSort = (cur: View["sort"], key: string): View["sort"] =>
  cur.key === key ? { key, desc: !cur.desc } : { key, desc: key === "edited" };

export const clampIndex = (i: number, len: number): number => (len === 0 ? -1 : Math.max(0, Math.min(i, len - 1)));
