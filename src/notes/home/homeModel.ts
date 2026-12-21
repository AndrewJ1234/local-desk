import type { TableRow } from "../../lib/api";

export type Group = { label: string; rows: TableRow[] };

const cmp = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });
const FRONTMATTER = /^\uFEFF?---\r?\n[\s\S]*?\r?\n---[ \t]*(\r?\n|$)/;

/** One level of folders: a note in "S/deep/a.md" belongs to "S"; top level is "". */
export const topFolder = (r: TableRow): string => r.folder.split("/")[0];

/** Folders for the left pane: those on disk (even empty) plus any a note sits in, with note counts. */
export function folderList(rows: TableRow[], onDisk: string[]): { name: string; count: number }[] {
  const counts = new Map<string, number>(onDisk.map((n) => [n, 0]));
  for (const r of rows) {
    const f = topFolder(r);
    if (f) counts.set(f, (counts.get(f) ?? 0) + 1);
  }
  return [...counts].map(([name, count]) => ({ name, count })).sort((a, b) => cmp(a.name, b.name));
}

/** `folder` null = every note; a name = that folder. */
export const inFolder = (rows: TableRow[], folder: string | null): TableRow[] =>
  folder === null ? rows : rows.filter((r) => topFolder(r) === folder);

export function filterRows(rows: TableRow[], q: string): TableRow[] {
  const needle = q.trim().toLowerCase();
  if (!needle) return rows;
  return rows.filter((r) => r.rel.toLowerCase().includes(needle) || r.text.toLowerCase().includes(needle));
}

const DAY = 86_400_000;
const startOfDay = (ms: number) => new Date(new Date(ms).setHours(0, 0, 0, 0)).getTime();

/** Newest first, grouped like Apple Notes: Today, Yesterday, Previous 7/30 Days, then month (this year) or year. */
export function groupByDate(rows: TableRow[], now: number): Group[] {
  const today = startOfDay(now);
  const thisYear = new Date(now).getFullYear();
  const label = (ms: number): string => {
    const d = startOfDay(ms);
    if (d >= today) return "Today";
    if (d >= today - DAY) return "Yesterday";
    if (d >= today - 7 * DAY) return "Previous 7 Days";
    if (d >= today - 30 * DAY) return "Previous 30 Days";
    const date = new Date(ms);
    return date.getFullYear() === thisYear ? date.toLocaleDateString("en-US", { month: "long" }) : String(date.getFullYear());
  };
  const out: Group[] = [];
  for (const r of [...rows].sort((a, b) => b.modified_ms - a.modified_ms)) {
    const l = label(r.modified_ms);
    const last = out[out.length - 1];
    if (last?.label === l) last.rows.push(r);
    else out.push({ label: l, rows: [r] });
  }
  return out;
}

/** First body line (no frontmatter, no leading #), for the list row. */
export function snippet(r: TableRow): string {
  const line = r.text
    .replace(FRONTMATTER, "")
    .split(/\r?\n/)
    .map((l) => l.replace(/^#+\s*/, "").trim())
    .find(Boolean);
  return line ? line.slice(0, 100) : "No additional text";
}
