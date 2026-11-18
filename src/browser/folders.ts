// Pure folder rules: Save-box rows and the saved badge.
import type { BrowserData, Folder } from "./tabs";

export const sansFragment = (url: string): string => url.split("#")[0];

/** Text to look for in notes: no fragment, one trailing "/" dropped; null for a site root. */
export function noteSearchText(url: string): string | null {
  const t = sansFragment(url).replace(/\/$/, "");
  return /^[a-z][a-z0-9+.-]*:\/\/[^/]*$/i.test(t) ? null : t;
}

export const spaceFolders = (d: BrowserData, space: number): Folder[] =>
  d.folders.filter((f) => f.space === space);

/** Folders in any space that hold this page (fragment ignored). */
export function foldersWith(d: BrowserData, url: string): Folder[] {
  const u = sansFragment(url);
  const ids = new Set(d.pages.filter((p) => sansFragment(p.url) === u).map((p) => p.folder));
  return d.folders.filter((f) => ids.has(f.id));
}

export function badgeText(fs: Folder[], notes = 0): string {
  const folders = fs.length === 0 ? "" : fs.length === 1 ? `In ${fs[0].name}` : `In ${fs.length} folders`;
  const n = notes === 0 ? "" : notes === 1 ? "1 note" : `${notes} notes`;
  return [folders, n].filter(Boolean).join(" · ");
}

export type SaveRow =
  | { kind: "folder"; folder: Folder }
  | { kind: "new"; name: string }
  | { kind: "note"; path: string; name: string };

export function saveRows(fs: Folder[], query: string, note?: { path: string; name: string }): SaveRow[] {
  const q = query.trim();
  const lq = q.toLowerCase();
  const rows: SaveRow[] = [...fs] // stable sort: ties keep data (ord) order
    .sort((a, b) => b.used_ms - a.used_ms)
    .filter((f) => f.name.toLowerCase().includes(lq))
    .map((folder) => ({ kind: "folder", folder }));
  if (q !== "" && !fs.some((f) => f.name.toLowerCase() === lq)) rows.push({ kind: "new", name: q });
  if (note && note.name.toLowerCase().includes(lq)) rows.unshift({ kind: "note", ...note });
  return rows;
}

/** One Markdown bullet for a page: `- [title](url)` plus ` — thought` when given. */
export function noteLine(title: string, url: string, thought: string): string {
  const t = (title || url).replace(/[[\]]/g, "\\$&");
  const u = /[\s()]/.test(url) ? `<${url}>` : url;
  const th = thought.trim();
  return `- [${t}](${u})${th ? ` — ${th}` : ""}`;
}

/** ⌘S goes to the note when it has focus, else to the Save box when the tab has a URL. */
export const saveKeyTarget = (noteFocused: boolean, hasUrl: boolean): "note" | "box" | null =>
  noteFocused ? "note" : hasUrl ? "box" : null;

/** The id in `after` that is not in `before` (the row a save just added). */
export const addedId = (before: { id: number }[], after: { id: number }[]): number | undefined => {
  const known = new Set(before.map((x) => x.id));
  return after.find((x) => !known.has(x.id))?.id;
};

/** A page title for a native menu item: at most 60 characters. */
export const menuTitle = (s: string): string => (s.length > 60 ? s.slice(0, 59) + "…" : s);
