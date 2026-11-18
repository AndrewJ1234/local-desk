// Pure rules for private tabs (never saved) and the palette list. Same base as Rust.
import { awakeIds, type BrowserData, type Tab } from "./tabs";

export const PRIVATE_BASE = 2_000_000_000;

export const isPrivate = (id: number): boolean => id >= PRIVATE_BASE;

export const nextPrivateId = (priv: Tab[]): number =>
  priv.reduce((m, t) => Math.max(m, t.id + 1), PRIVATE_BASE);

/** Private tabs go after the stored tabs of their own space; each space keeps its order. */
export function withPrivate(d: BrowserData, priv: Tab[]): BrowserData {
  const known = new Set(d.spaces.map((s) => s.id));
  const tabs = d.spaces.flatMap((s) => [
    ...d.tabs.filter((t) => t.space === s.id),
    ...priv.filter((t) => t.space === s.id),
  ]);
  // A tab of an unknown space is kept, at the end, never dropped.
  const orphans = [...d.tabs, ...priv].filter((t) => !known.has(t.space));
  return { ...d, tabs: [...tabs, ...orphans] };
}

/** The tab to show after `id` closes: the next one in its space, else the previous one. */
export function nextAfterClose(tabs: Tab[], id: number): Tab | undefined {
  const t = tabs.find((x) => x.id === id);
  if (!t) return undefined;
  const mates = tabs.filter((x) => x.space === t.space);
  const i = mates.findIndex((x) => x.id === id);
  return mates[i + 1] ?? mates[i - 1];
}

const host = (url: string): string => {
  try {
    return new URL(url).host || url;
  } catch {
    return url;
  }
};

export function paletteEntries(
  d: BrowserData,
  priv: Tab[],
): { kind: "tab" | "page"; id: number; url: string; text: string }[] {
  const tabs = withPrivate(d, priv).tabs
    .filter((t) => t.url !== "")
    .map((t) => {
      const where = isPrivate(t.id) ? "Private" : d.spaces.find((s) => s.id === t.space)?.name ?? "";
      return { kind: "tab" as const, id: t.id, url: t.url, text: `${t.title || host(t.url)} — ${where}` };
    });
  const pages = d.pages.map((p) => ({
    kind: "page" as const,
    id: p.id,
    url: p.url,
    text: `${p.title || p.url} — ${d.folders.find((f) => f.id === p.folder)?.name ?? ""}`,
  }));
  return [...tabs, ...pages];
}

/** Awake ids: the stored rule (visible, kept, 4 newest) plus every private tab, which takes no recent place. */
export function awakeWithPrivate(stored: Tab[], priv: Tab[], vis: number, recent = 4): Set<number> {
  const awake = awakeIds(stored.filter((t) => !isPrivate(t.id)), vis, recent);
  for (const t of priv) awake.add(t.id);
  return awake;
}

/** Tabs the throwaway cleanup may look at: stored ones only. */
export const cleanupInput = (d: BrowserData): Tab[] => d.tabs.filter((t) => !isPrivate(t.id));
