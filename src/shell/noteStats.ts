import { useSyncExternalStore } from "react";
import type { wordStats } from "../notes/wordCount";

type Stats = ReturnType<typeof wordStats>;

let current: { id: string; stats: Stats } | null = null;
const listeners = new Set<() => void>();

/** The active note editor publishes its stats here for the status bar; null withdraws them. */
export function setNoteStats(id: string, stats: Stats | null): void {
  if (stats) current = { id, stats };
  else if (current?.id === id) current = null;
  else return;
  listeners.forEach((l) => l());
}

export function useNoteStats(): Stats | null {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    () => current?.stats ?? null,
  );
}

export function formatNoteStats({ words, minutes }: Stats): string {
  return `${words.toLocaleString()} words · ${minutes} min read`;
}
