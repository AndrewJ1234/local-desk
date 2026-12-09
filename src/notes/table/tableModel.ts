import type { TableRow } from "../../lib/api";
import { findTags } from "../links";
import { wordStats } from "../wordCount";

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
const derived = new WeakMap<TableRow, { tags: string[]; words: number; minutes: number }>();
function derive(row: TableRow) {
  let d = derived.get(row);
  if (!d) {
    const fm = cell(row, "tags").split(",").map((t) => t.trim().replace(/^#/, "").toLowerCase());
    const body = findTags(row.text.replace(FRONTMATTER, "")).map((t) => t.tag.replace(/^#/, ""));
    d = { tags: [...new Set([...fm, ...body].filter(Boolean))], ...wordStats(row.text) };
    derived.set(row, d);
  }
  return d;
}

/** Frontmatter `tags` (comma list) plus body `#tags`: lowercased, deduped, no `#`. */
export const rowTags = (row: TableRow): string[] => derive(row).tags;
export const rowWords = (row: TableRow): number => derive(row).words;
export const rowMinutes = (row: TableRow): number => derive(row).minutes;

export type Block =
  | { kind: "heading"; text: string }
  | { kind: "bullet"; text: string }
  | { kind: "todo"; text: string; done: boolean }
  | { kind: "paragraph"; text: string };

/** The first `maxLines` non-blank lines after the frontmatter, typed for the preview. */
export function previewBlocks(text: string, maxLines: number): Block[] {
  const body = text.replace(FRONTMATTER, "");
  const out: Block[] = [];
  for (const line of body.split(/\r?\n/)) {
    if (out.length >= maxLines) break;
    const t = line.trim();
    if (!t) continue;
    let m: RegExpMatchArray | null;
    if ((m = t.match(/^#{1,6}\s+(.*)$/))) out.push({ kind: "heading", text: m[1] });
    else if ((m = t.match(/^[-*+]\s+\[([ xX])\]\s+(.*)$/))) out.push({ kind: "todo", text: m[2], done: m[1] !== " " });
    else if ((m = t.match(/^[-*+]\s+(.*)$/))) out.push({ kind: "bullet", text: m[1] });
    else out.push({ kind: "paragraph", text: t });
  }
  return out;
}

/** "Untitled", then "Untitled 2", … : the first name no top-level note uses. */
export function nextUntitled(rows: TableRow[], skip = 0): string {
  const used = new Set(rows.filter((r) => r.folder === "").map((r) => noteName(r).toLowerCase()));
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
