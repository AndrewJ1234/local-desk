// Pure tab rules: which tabs stay awake, which webviews to open/close, tile letters.
export type SpaceColor = "blue" | "green" | "orange" | "red" | "purple" | "gray";
export interface Space { id: number; name: string; color: SpaceColor }
export interface Tab { id: number; space: number; url: string; title: string; seen_ms: number; keep_awake: boolean }
export interface Folder { id: number; space: number; name: string; used_ms: number }
export interface Page { id: number; folder: number; title: string; url: string; thought: string; added_ms: number }
export interface BrowserData { spaces: Space[]; tabs: Tab[]; folders: Folder[]; pages: Page[]; adblock_off: string[] }

export const SPACE_COLORS: Record<SpaceColor, string> = {
  blue: "#0a84ff",
  green: "#32d74b",
  orange: "#ff9f0a",
  red: "#ff453a",
  purple: "#bf5af2",
  gray: "#98989d",
};

/** A tab narrower than this many px shows its tile only. */
export const NARROW_PX = 48;

const newest = (tabs: Tab[]): Tab | undefined =>
  tabs.reduce<Tab | undefined>((m, t) => (!m || t.seen_ms > m.seen_ms ? t : m), undefined);

export function activeSpaceId(d: BrowserData): number {
  return newest(d.tabs)?.space ?? d.spaces[0].id;
}

/** Returns -1 for a space with no tabs; unreachable because the db keeps one tab per space. */
export function visibleTabId(d: BrowserData, space: number): number {
  return newest(d.tabs.filter((t) => t.space === space))?.id ?? -1;
}

export function awakeIds(tabs: Tab[], visible: number, recent = 4): Set<number> {
  // Empty tabs never have a webview, so they take no recent place.
  const rest = tabs.filter((t) => t.id !== visible && !t.keep_awake && t.url !== "");
  const newestRest = [...rest].sort((a, b) => b.seen_ms - a.seen_ms).slice(0, recent);
  return new Set([
    visible,
    ...tabs.filter((t) => t.keep_awake).map((t) => t.id),
    ...newestRest.map((t) => t.id),
  ]);
}

export function syncPlan(
  open: Set<number>,
  awake: Set<number>,
  visible: Tab,
): { close: number[]; open: number | null } {
  return {
    close: [...open].filter((id) => !awake.has(id)).sort((a, b) => a - b),
    open: !open.has(visible.id) && visible.url !== "" ? visible.id : null,
  };
}

export function tileLetter(t: Tab): string {
  try {
    return new URL(t.url).hostname.replace(/^www\./, "").charAt(0).toUpperCase();
  } catch {
    return "";
  }
}
