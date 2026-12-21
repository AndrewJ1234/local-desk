import { describe, expect, it } from "vitest";
import type { TableRow } from "../../lib/api";
import { filterRows, folderList, groupByDate, inFolder, snippet, topFolder } from "./homeModel";

const NOW = new Date(2026, 11, 20, 15, 0).getTime(); // Sun Dec 20 2026, local
const at = (y: number, m: number, d: number) => new Date(y, m - 1, d, 12).getTime();
const row = (rel: string, modified_ms = 1, text = ""): TableRow => {
  const i = rel.lastIndexOf("/");
  return { path: "/d/" + rel, rel, folder: i < 0 ? "" : rel.slice(0, i), modified_ms, created_ms: modified_ms, text, props: [] };
};

describe("folders", () => {
  it("topFolder is the first path part", () => {
    expect(topFolder(row("a.md"))).toBe("");
    expect(topFolder(row("S/a.md"))).toBe("S");
    expect(topFolder(row("S/deep/a.md"))).toBe("S");
  });
  it("folderList merges disk folders and note folders, with counts, case-insensitive order", () => {
    const rows = [row("a.md"), row("S/a.md"), row("S/deep/b.md"), row("daily/c.md")];
    expect(folderList(rows, ["Ideas", "daily"])).toEqual([
      { name: "daily", count: 1 },
      { name: "Ideas", count: 0 },
      { name: "S", count: 2 },
    ]);
  });
  it("inFolder: null is every note, a name is that folder (and below)", () => {
    const rows = [row("a.md"), row("S/a.md"), row("S/deep/b.md")];
    expect(inFolder(rows, null)).toHaveLength(3);
    expect(inFolder(rows, "S").map((r) => r.rel)).toEqual(["S/a.md", "S/deep/b.md"]);
  });
});

describe("filterRows", () => {
  it("matches name or text, case-insensitive; empty keeps all", () => {
    const rows = [row("Dec headache.md", 1, "behind the eyes"), row("goals.md", 1, "Ship it")];
    expect(filterRows(rows, "")).toHaveLength(2);
    expect(filterRows(rows, "HEAD").map((r) => r.rel)).toEqual(["Dec headache.md"]);
    expect(filterRows(rows, "ship").map((r) => r.rel)).toEqual(["goals.md"]);
  });
});

describe("groupByDate", () => {
  it("groups newest first: Today, Yesterday, 7 days, 30 days, months, years", () => {
    const rows = [
      row("old.md", at(2025, 3, 2)),
      row("nov.md", at(2026, 11, 2)),
      row("d30.md", at(2026, 11, 25)),
      row("d7.md", at(2026, 12, 15)),
      row("yest.md", at(2026, 12, 19)),
      row("today.md", at(2026, 12, 20)),
      row("today2.md", at(2026, 12, 20) + 5),
    ];
    const g = groupByDate(rows, NOW);
    expect(g.map((x) => x.label)).toEqual(["Today", "Yesterday", "Previous 7 Days", "Previous 30 Days", "November", "2025"]);
    expect(g[0].rows.map((r) => r.rel)).toEqual(["today2.md", "today.md"]);
  });
  it("empty list gives no groups", () => expect(groupByDate([], NOW)).toEqual([]));
});

describe("snippet", () => {
  it("first body line without frontmatter or heading marks", () => {
    expect(snippet(row("a.md", 1, "---\nseverity: 3\n---\n\n# Dec 19\nStarted at 2pm"))).toBe("Dec 19");
    expect(snippet(row("a.md", 1, "\n\nplain line\nsecond"))).toBe("plain line");
  });
  it("says so when empty, and caps length", () => {
    expect(snippet(row("a.md", 1, ""))).toBe("No additional text");
    expect(snippet(row("a.md", 1, "x".repeat(300)))).toHaveLength(100);
  });
});
