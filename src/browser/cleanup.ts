// Pure cleanup rules: which tabs are throwaway.
import { sansFragment } from "./folders";
import type { Tab } from "./tabs";

export function isSearch(url: string): boolean {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  const h = u.hostname;
  if (h === "duckduckgo.com") return u.searchParams.has("q");
  if (h === "bing.com" || h === "www.bing.com") return u.pathname === "/search";
  return /^(www\.)?google\.(com?\.)?[a-z]{2,3}$/.test(h) && u.pathname === "/search";
}

export function throwawayIds(tabs: Tab[], visible: number, now: number, idleMs = 3_600_000): number[] {
  const newest = new Map<string, number>(); // space + url -> largest seen_ms
  for (const t of tabs) {
    if (t.url === "") continue;
    const k = `${t.space} ${sansFragment(t.url)}`;
    newest.set(k, Math.max(newest.get(k) ?? -Infinity, t.seen_ms));
  }
  const ids = tabs
    .filter((t) => {
      if (t.id === visible || t.keep_awake || now - t.seen_ms < idleMs) return false;
      if (t.url === "" || t.url === "about:blank" || isSearch(t.url)) return true;
      return newest.get(`${t.space} ${sansFragment(t.url)}`)! > t.seen_ms;
    })
    .map((t) => t.id);
  // Never remove every tab of a space: keep the most recently seen one.
  for (const space of new Set(tabs.map((t) => t.space))) {
    const mine = tabs.filter((t) => t.space === space);
    if (mine.every((t) => ids.includes(t.id))) {
      const keep = mine.reduce((a, b) => (b.seen_ms > a.seen_ms ? b : a));
      ids.splice(ids.indexOf(keep.id), 1);
    }
  }
  return ids.sort((a, b) => a - b);
}
