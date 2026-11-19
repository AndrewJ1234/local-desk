import { describe, expect, it } from "vitest";
import { addedId, badgeText, foldersWith, menuTitle, noteLine, noteSearchText, saveKeyTarget, saveRows, spaceFolders } from "./folders";
import type { BrowserData, Folder } from "./tabs";

const f = (id: number, space: number, name: string, used_ms: number): Folder => ({ id, space, name, used_ms });
const d: BrowserData = {
  spaces: [],
  tabs: [],
  folders: [f(1, 1, "Rust", 5), f(2, 1, "Recipes", 9), f(3, 2, "Rust", 1)],
  pages: [
    { id: 1, folder: 1, title: "t", url: "https://a.com/x#top", thought: "", added_ms: 1 },
    { id: 2, folder: 3, title: "t", url: "https://a.com/x", thought: "", added_ms: 2 },
  ],
  adblock_off: [],
};

describe("folders", () => {
  it("spaceFolders keeps data order", () => {
    expect(spaceFolders(d, 1).map((x) => x.id)).toEqual([1, 2]);
  });
  it("foldersWith ignores the fragment", () => {
    expect(foldersWith(d, "https://a.com/x#other").map((x) => x.id)).toEqual([1, 3]);
    expect(foldersWith(d, "https://b.com")).toEqual([]);
  });
  it("badgeText", () => {
    expect(badgeText([])).toBe("");
    expect(badgeText([d.folders[0]])).toBe("In Rust");
    expect(badgeText(d.folders)).toBe("In 3 folders");
  });
  it("saveRows orders by used_ms, filters, adds new row", () => {
    const fs = spaceFolders(d, 1);
    expect(saveRows(fs, "").map((r) => r.kind === "folder" && r.folder.name)).toEqual(["Recipes", "Rust"]);
    expect(saveRows(fs, "ru")).toEqual([{ kind: "folder", folder: fs[0] }, { kind: "new", name: "ru" }]);
    expect(saveRows(fs, "rust")).toEqual([{ kind: "folder", folder: fs[0] }]);
    expect(saveRows(fs, " Go ")).toEqual([{ kind: "new", name: "Go" }]);
  });
  it("saveRows ties keep data order", () => {
    const fs = [f(1, 1, "A", 0), f(2, 1, "B", 0)];
    expect(saveRows(fs, "").map((r) => r.kind === "folder" && r.folder.id)).toEqual([1, 2]);
  });
});

describe("addedId", () => {
  it("finds the new id, or none", () => {
    expect(addedId([{ id: 1 }], [{ id: 1 }, { id: 5 }])).toBe(5);
    expect(addedId([{ id: 1 }], [{ id: 1 }])).toBeUndefined();
  });
});

describe("menuTitle", () => {
  it("keeps up to 60 characters, cuts longer to 59 plus an ellipsis", () => {
    expect(menuTitle("a".repeat(60))).toBe("a".repeat(60));
    expect(menuTitle("a".repeat(61))).toBe("a".repeat(59) + "…");
  });
});

describe("note beside", () => {
  it("noteLine", () => {
    expect(noteLine("A [b]", "https://x.com/a b", "")).toBe("- [A \\[b\\]](<https://x.com/a b>)");
    expect(noteLine("T", "https://x.com/(a)", " why ")).toBe("- [T](<https://x.com/(a)>) — why");
    expect(noteLine("", "https://x.com", "  ")).toBe("- [https://x.com](https://x.com)");
  });
  it("badgeText with notes", () => {
    expect(badgeText([], 1)).toBe("1 note");
    expect(badgeText([f(1, 1, "Rust", 0)], 2)).toBe("In Rust · 2 notes");
    expect(badgeText([], 0)).toBe("");
  });
  it("saveRows note row", () => {
    const fs = [f(1, 1, "Rust", 1)];
    const note = { path: "/n/Ideas.md", name: "Ideas" };
    expect(saveRows(fs, "", note)[0]).toEqual({ kind: "note", ...note });
    expect(saveRows(fs, "IDE", note)[0]).toEqual({ kind: "note", ...note });
    expect(saveRows(fs, "ru", note).some((r) => r.kind === "note")).toBe(false);
  });
  it("saveKeyTarget", () => {
    expect(saveKeyTarget(true, true)).toBe("note");
    expect(saveKeyTarget(true, false)).toBe("note");
    expect(saveKeyTarget(false, true)).toBe("box");
    expect(saveKeyTarget(false, false)).toBeNull();
  });
});

describe("noteSearchText", () => {
  it("drops the fragment and one trailing slash", () => {
    expect(noteSearchText("https://a.com/x/#top")).toBe("https://a.com/x");
    expect(noteSearchText("https://a.com/x//")).toBe("https://a.com/x/");
  });
  it("is null for a site root", () => {
    expect(noteSearchText("https://github.com")).toBeNull();
    expect(noteSearchText("https://github.com/")).toBeNull();
    expect(noteSearchText("https://github.com/#x")).toBeNull();
  });
  it("keeps a path", () => expect(noteSearchText("https://github.com/rust")).toBe("https://github.com/rust"));
});
