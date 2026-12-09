import { describe, expect, it } from "vitest";
import type { TableRow } from "../../lib/api";
import { DEFAULT_VIEW, applyView, clampIndex, columns, folders, nextSort, noteName, statusValues } from "./tableModel";

const row = (rel: string, modified_ms: number, props: [string, string][] = []): TableRow => {
  const i = rel.lastIndexOf("/");
  return { path: "/d/" + rel, rel, folder: i < 0 ? "" : rel.slice(0, i), modified_ms, created_ms: modified_ms, text: "", props };
};

describe("columns", () => {
  it("picks by count, shows in first-appearance order, merges case, caps", () => {
    const rows = [
      row("a.md", 1, [["Status", "x"], ["b", "1"]]),
      row("b.md", 2, [["status", "y"], ["c", "1"]]),
      row("c.md", 3, [["c", "1"], ["d", "1"]]),
    ];
    expect(columns(rows)).toEqual([
      { key: "status", label: "Status" },
      { key: "b", label: "b" },
      { key: "c", label: "c" },
      { key: "d", label: "d" },
    ]);
    const many = [row("m.md", 1, Array.from({ length: 12 }, (_, i) => [`k${i}`, "v"] as [string, string]))];
    expect(columns(many)).toHaveLength(8);
    expect(columns(many, 2)).toHaveLength(2);
    // z is used most so it beats y; x wins the x/y tie; shown in first-appearance order.
    const picked = [row("a.md", 1, [["x", "1"]]), row("b.md", 1, [["y", "1"], ["z", "1"]]), row("c.md", 1, [["z", "1"]])];
    expect(columns(picked, 2).map((c) => c.key)).toEqual(["x", "z"]);
  });
});

describe("applyView", () => {
  const rows = [
    row("Ann.md", 1, [["n", "10"]]),
    row("sub/b.md", 2, [["n", "2"], ["Status", "Active"], ["who", "ANN"]]),
    row("c.md", 3, []),
  ];
  const cols = columns(rows);
  it("text matches name or cell, case-insensitive", () => {
    const r = applyView(rows, cols, { ...DEFAULT_VIEW, text: "ann" });
    expect(r.map((x) => x.rel).sort()).toEqual(["Ann.md", "sub/b.md"]);
  });
  it("folder and status filters", () => {
    expect(applyView(rows, cols, { ...DEFAULT_VIEW, folder: "" }).map((x) => x.rel)).toEqual(["c.md", "Ann.md"]);
    expect(applyView(rows, cols, { ...DEFAULT_VIEW, status: "active" }).map((x) => x.rel)).toEqual(["sub/b.md"]);
  });
  it("numeric sort, empties last both ways", () => {
    const asc = applyView(rows, cols, { ...DEFAULT_VIEW, sort: { key: "n", desc: false } });
    expect(asc.map((x) => x.rel)).toEqual(["sub/b.md", "Ann.md", "c.md"]);
    const desc = applyView(rows, cols, { ...DEFAULT_VIEW, sort: { key: "n", desc: true } });
    expect(desc.map((x) => x.rel)).toEqual(["Ann.md", "sub/b.md", "c.md"]);
  });
  it("default view is edited newest first", () => {
    expect(applyView(rows, cols, DEFAULT_VIEW).map((x) => x.modified_ms)).toEqual([3, 2, 1]);
  });
});

describe("helpers", () => {
  it("nextSort", () => {
    expect(nextSort({ key: "edited", desc: true }, "edited")).toEqual({ key: "edited", desc: false });
    expect(nextSort({ key: "edited", desc: true }, "name")).toEqual({ key: "name", desc: false });
    expect(nextSort({ key: "name", desc: false }, "edited")).toEqual({ key: "edited", desc: true });
  });
  it("statusValues / folders / noteName / clampIndex", () => {
    expect(statusValues([row("a.md", 1)])).toBeNull();
    expect(statusValues([row("a.md", 1, [["Status", "b"]]), row("c.md", 1, [["status", "a"]]), row("d.md", 1, [["status", ""]])])).toEqual(["a", "b"]);
    expect(folders([row("z/a.md", 1), row("b.md", 1), row("m/a.md", 1)])).toEqual(["", "m", "z"]);
    expect(noteName(row("z/a.b.md", 1))).toBe("a.b");
    expect(clampIndex(5, 2)).toBe(1);
    expect(clampIndex(0, 0)).toBe(-1);
    expect(clampIndex(-3, 2)).toBe(0);
  });
});
