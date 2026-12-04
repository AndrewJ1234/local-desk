import { describe, expect, it } from "vitest";
import type { BrowserData, Tab } from "./tabs";
import { PRIVATE_BASE, isPrivate, nextAfterClose, nextPrivateId, paletteEntries, withPrivate, awakeWithPrivate, cleanupInput } from "./privateTabs";

const tab = (id: number, space: number, url: string, title = ""): Tab =>
  ({ id, space, url, title, seen_ms: 0, keep_awake: false });
const data: BrowserData = {
  spaces: [{ id: 1, name: "Work", color: "blue" }, { id: 2, name: "Home", color: "green" }],
  tabs: [tab(1, 1, "https://www.a.com/x", "A page"), tab(2, 2, "https://b.com/"), tab(3, 1, "")],
  folders: [{ id: 5, space: 1, name: "Reading", used_ms: 0 }],
  pages: [
    { id: 9, folder: 5, title: "", url: "https://p.com/", thought: "", added_ms: 0 },
    { id: 10, folder: 5, title: "Named", url: "https://q.com/", thought: "", added_ms: 0 },
  ],
  adblock_off: [],
};

describe("private tabs", () => {
  it("knows private ids", () => {
    expect(isPrivate(PRIVATE_BASE)).toBe(true);
    expect(isPrivate(PRIVATE_BASE - 1)).toBe(false);
  });
  it("next id", () => {
    expect(nextPrivateId([])).toBe(PRIVATE_BASE);
    expect(nextPrivateId([tab(PRIVATE_BASE + 4, 1, "u")])).toBe(PRIVATE_BASE + 5);
  });
  it("withPrivate appends after the stored tabs of the same space", () => {
    const p1 = tab(PRIVATE_BASE, 1, "https://z.com/");
    const p2 = tab(PRIVATE_BASE + 1, 2, "https://y.com/");
    const out = withPrivate(data, [p2, p1]);
    expect(out.tabs.map((t) => t.id)).toEqual([1, 3, PRIVATE_BASE, 2, PRIVATE_BASE + 1]);
    expect(out.spaces).toBe(data.spaces);
    expect(out.folders).toBe(data.folders);
    expect(out.pages).toBe(data.pages);
  });
  it("palette entries", () => {
    const priv = [tab(PRIVATE_BASE, 1, "https://z.com/", "Secret")];
    expect(paletteEntries(data, priv)).toEqual([
      { kind: "tab", id: 1, url: "https://www.a.com/x", text: "A page — Work" },
      { kind: "tab", id: PRIVATE_BASE, url: "https://z.com/", text: "Secret — Private" },
      { kind: "tab", id: 2, url: "https://b.com/", text: "b.com — Home" },
      { kind: "page", id: 9, url: "https://p.com/", text: "https://p.com/ — Reading" },
      { kind: "page", id: 10, url: "https://q.com/", text: "Named — Reading" },
    ]);
  });

  it("keeps tabs of an unknown space at the end", () => {
    const orphan = tab(PRIVATE_BASE, 99, "https://o.com/");
    expect(withPrivate(data, [orphan]).tabs[3]).toBe(orphan);
  });
  it("palette falls back to the url when there is no host", () => {
    const d = { ...data, tabs: [tab(1, 1, "not a url")] };
    expect(paletteEntries(d, [])[0].text).toBe("not a url — Work");
    const f = { ...data, tabs: [tab(1, 1, "about:blank")] };
    expect(paletteEntries(f, [])[0].text).toBe("about:blank — Work");
  });
});

describe("nextAfterClose", () => {
  const ts = [tab(1, 1, "a"), tab(2, 2, "b"), tab(PRIVATE_BASE, 1, "p"), tab(PRIVATE_BASE + 1, 1, "q")];
  it("takes the next tab of the same space", () => {
    expect(nextAfterClose(ts, PRIVATE_BASE)?.id).toBe(PRIVATE_BASE + 1);
  });
  it("takes the previous one when it is last", () => {
    expect(nextAfterClose(ts, PRIVATE_BASE + 1)?.id).toBe(PRIVATE_BASE);
  });
  it("is undefined for the only tab of a space or an unknown id", () => {
    expect(nextAfterClose(ts, 2)).toBeUndefined();
    expect(nextAfterClose(ts, 99)).toBeUndefined();
  });
});

describe("awakeWithPrivate", () => {
  const stored = [1, 2, 3, 4, 5, 6, 7].map((i) => ({ ...tab(i, 1, `u${i}`), seen_ms: i }));
  const privs = [PRIVATE_BASE, PRIVATE_BASE + 1, PRIVATE_BASE + 2, PRIVATE_BASE + 3, PRIVATE_BASE + 4, PRIVATE_BASE + 5]
    .map((id) => ({ ...tab(id, 1, "p"), seen_ms: 100 }));
  it("keeps every private tab awake and the visible one", () => {
    const a = awakeWithPrivate(stored, privs, 1);
    for (const p of privs) expect(a.has(p.id)).toBe(true);
    expect(a.has(1)).toBe(true);
  });
  it("private tabs take no recent place", () => {
    const a = awakeWithPrivate(stored, privs, 1);
    expect([...a].filter((id) => !isPrivate(id)).sort()).toEqual([1, 4, 5, 6, 7]);
  });
  it("the visible private id is in", () => {
    expect(awakeWithPrivate(stored, privs, PRIVATE_BASE + 2).has(PRIVATE_BASE + 2)).toBe(true);
  });
});

describe("cleanupInput", () => {
  it("never holds a private id", () => {
    const merged = withPrivate(data, [tab(PRIVATE_BASE, 1, "https://z.com/")]);
    expect(cleanupInput(merged).map((t) => t.id)).toEqual([1, 3, 2]);
    expect(cleanupInput(data)).toEqual(data.tabs);
  });
});
