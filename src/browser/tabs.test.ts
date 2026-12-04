import { describe, expect, it } from "vitest";
import { activeSpaceId, awakeIds, syncPlan, tileLetter, visibleTabId, type BrowserData, type Tab } from "./tabs";

const tab = (id: number, seen_ms: number, o: Partial<Tab> = {}): Tab => ({
  id, space: 1, url: "https://a.com", title: "", seen_ms, keep_awake: false, ...o,
});

describe("awakeIds", () => {
  const tabs = [1, 2, 3, 4, 5, 6, 7].map((i) => tab(i, i * 10));
  it("keeps the visible tab and the 4 newest others", () => {
    expect(awakeIds(tabs, 1)).toEqual(new Set([1, 7, 6, 5, 4]));
  });
  it("adds Keep Awake tabs outside the 4", () => {
    const t = tabs.map((x) => (x.id === 2 ? { ...x, keep_awake: true } : x));
    expect(awakeIds(t, 7)).toEqual(new Set([7, 2, 6, 5, 4, 3]));
  });
  it("does not give empty tabs a recent place", () => {
    const t = tabs.map((x) => (x.id === 7 ? { ...x, url: "" } : x));
    expect(awakeIds(t, 1)).toEqual(new Set([1, 6, 5, 4, 3]));
  });
  it("counts tabs of all spaces together", () => {
    const t = tabs.map((x) => (x.id % 2 ? { ...x, space: 2 } : x));
    expect(awakeIds(t, 1)).toEqual(new Set([1, 7, 6, 5, 4]));
  });
});

describe("syncPlan", () => {
  it("closes open non-awake tabs and opens the visible one", () => {
    expect(syncPlan(new Set([1, 2, 3]), new Set([1, 2]), tab(4, 1))).toEqual({ close: [3], open: 4 });
  });
  it("does not open a visible tab that is already open", () => {
    expect(syncPlan(new Set([1, 4]), new Set([1, 4]), tab(4, 1)).open).toBeNull();
  });
  it("does not open an empty tab", () => {
    expect(syncPlan(new Set(), new Set([4]), tab(4, 1, { url: "" })).open).toBeNull();
  });
  it("lists close ids in ascending order", () => {
    expect(syncPlan(new Set([9, 3, 5]), new Set(), tab(1, 1)).close).toEqual([3, 5, 9]);
  });
});

describe("activeSpaceId / visibleTabId", () => {
  const d: BrowserData = {
    spaces: [{ id: 1, name: "A", color: "blue" }, { id: 2, name: "B", color: "red" }],
    tabs: [tab(1, 10), tab(2, 50, { space: 2 }), tab(3, 30, { space: 2 })],
    folders: [],
    pages: [],
    adblock_off: [],
  };
  it("pick the largest seen_ms", () => {
    expect(activeSpaceId(d)).toBe(2);
    expect(visibleTabId(d, 2)).toBe(2);
    expect(visibleTabId(d, 1)).toBe(1);
  });
  it("falls back to the first space with no tabs", () => {
    expect(activeSpaceId({ ...d, tabs: [] })).toBe(1);
  });
});

describe("tileLetter", () => {
  it("uses the host without www, upper case", () => {
    expect(tileLetter(tab(1, 1, { url: "https://www.github.com/x" }))).toBe("G");
  });
  it("is empty for empty or bad URLs", () => {
    expect(tileLetter(tab(1, 1, { url: "" }))).toBe("");
    expect(tileLetter(tab(1, 1, { url: "nope" }))).toBe("");
  });
});
