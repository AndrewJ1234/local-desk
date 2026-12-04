import { describe, expect, it } from "vitest";
import type { Commit } from "../lib/api";
import { layout, stripPrefix } from "./lanes";

const c = (hash: string, parents: string[], pushed = false): Commit => ({
  hash, parents, subject: hash, author: "a", time: 0, pushed,
});

describe("layout", () => {
  it("straight line stays on lane 0", () => {
    const rows = layout([c("a", ["b"]), c("b", ["c"]), c("c", ["x"])]);
    expect(rows.every((r) => r.lane === 0)).toBe(true);
    expect(rows[0].segs).toContain("down0");
    expect(rows[0].segs).not.toContain("up0");
    expect(rows[2].segs).toContain("down0");
  });

  it("merge puts the second parent on lane 1 with in1 and out1", () => {
    const rows = layout([c("M", ["F", "B"]), c("B", ["F"]), c("F", ["x"])]);
    expect(rows[0]).toMatchObject({ lane: 0, merge: true });
    expect(rows[0].segs).toContain("in1");
    expect(rows[1].lane).toBe(1);
    expect(rows[1].segs).toEqual(expect.arrayContaining(["up1", "down1"]));
    expect(rows[2].segs).toContain("out1");
  });

  it("passes lane 1 through lane-0 rows while open", () => {
    const rows = layout([c("M", ["F", "B"]), c("L", ["F"]), c("B", ["F"]), c("F", [])]);
    expect(rows[0].segs).toContain("in1");
    expect(rows[1].segs).toEqual(expect.arrayContaining(["up1", "down1"]));
  });

  it("never uses a third lane", () => {
    const rows = layout([
      c("M1", ["M2", "A"]), c("M2", ["F", "B"]), c("A", ["F"]), c("B", ["F"]), c("F", []),
    ]);
    expect(rows.every((r) => r.lane === 0 || r.lane === 1)).toBe(true);
  });

  it("handles octopus merges", () => {
    const rows = layout([c("O", ["F", "A", "B"]), c("A", ["F"]), c("B", ["F"]), c("F", [])]);
    expect(rows.every((r) => r.lane === 0 || r.lane === 1)).toBe(true);
  });

  it("copies pushed", () => {
    const rows = layout([c("a", ["b"], true), c("b", [], false)]);
    expect(rows.map((r) => r.pushed)).toEqual([true, false]);
  });
});

describe("stripPrefix", () => {
  it("strips known conventional prefixes only", () => {
    expect(stripPrefix("feat: Today cards")).toBe("Today cards");
    expect(stripPrefix("fix(ui)!: X")).toBe("X");
    expect(stripPrefix("Merge pull request #17 from a/b")).toBe("Merge pull request #17 from a/b");
    expect(stripPrefix("nofix: x")).toBe("nofix: x");
  });
});
