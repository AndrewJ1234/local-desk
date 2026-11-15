import type { NoteMeta } from "./api";

export function filterNotes(notes: NoteMeta[], q: string): NoteMeta[] {
  const needle = q.trim().toLowerCase();
  if (!needle) return notes;
  return notes.filter((n) => n.rel.toLowerCase().includes(needle));
}

export function recentNotes(notes: NoteMeta[], n = 10): NoteMeta[] {
  return [...notes].sort((a, b) => b.modified_ms - a.modified_ms).slice(0, n);
}

export function pinnedNotes(notes: NoteMeta[], pinned: string[]): NoteMeta[] {
  const byPath = new Map(notes.map((n) => [n.path, n]));
  return pinned.flatMap((p) => {
    const n = byPath.get(p);
    return n ? [n] : [];
  });
}

/** The name typed for a new note, trimmed and without a ".md" ending ("" means nothing to create). */
export function newNoteName(typed: string): string {
  return typed.trim().replace(/\.md$/i, "").trim();
}
