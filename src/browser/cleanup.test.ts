import { describe, expect, it } from "vitest";
import { isSearch, throwawayIds } from "./cleanup";
import type { Tab } from "./tabs";

describe("isSearch", () => {
  it("true for searches", () => {
    for (const u of [
      "https://www.google.com/search?q=x",
      "https://google.co.uk/search?q=x",
      "https://www.google.co.uk/search?q=x",
      "https://google.com.au/search?q=x",
      "https://duckduckgo.com/?q=x",
      "https://www.bing.com/search?q=x",
    ]) expect(isSearch(u)).toBe(true);
  });
  it("false otherwise", () => {
    for (const u of [
      "https://google.com/maps",
      "https://duckduckgo.com/about",
      "https://notgoogle.com/search?q=x",
      "https://google.evil.com/search?q=x",
      "not a url",
    ]) expect(isSearch(u)).toBe(false);
  });
});

const H = 3_600_000;
const t = (id: number, url: string, seen_ms: number, o: Partial<Tab> = {}): Tab => ({
  id, space: 1, url, title: "", seen_ms, keep_awake: false, ...o,
});
const NOW = 10 * H;
const OLD = 0;
const S = "https://www.google.com/search?q=x";

describe("throwawayIds", () => {
  it("closes idle empty, blank, search and older duplicate", () => {
    const tabs = [
      t(9, "https://v.com", NOW),
      t(1, "", OLD),
      t(2, "about:blank", OLD),
      t(3, S, OLD),
      t(4, "https://a.com/p#x", OLD),
      t(5, "https://a.com/p", OLD + 1),
    ];
    expect(throwawayIds(tabs, 9, NOW)).toEqual([1, 2, 3, 4]);
  });
  it("keeps visible, keep-awake, recent, newest copy, other-space duplicates", () => {
    const tabs = [
      t(1, S, OLD),
      t(2, S, OLD, { keep_awake: true }),
      t(3, S, NOW - 600_000),
      t(4, "https://a.com/p", OLD, { space: 1 }),
      t(5, "https://a.com/p", OLD, { space: 2 }),
    ];
    expect(throwawayIds(tabs, 1, NOW)).toEqual([]);
  });
  it("never empties a space", () => {
    expect(throwawayIds([t(1, "", OLD)], 99, NOW)).toEqual([]);
    expect(throwawayIds([t(1, "", OLD), t(2, "about:blank", OLD + 5)], 99, NOW)).toEqual([1]);
  });
});
