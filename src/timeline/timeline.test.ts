import { describe, expect, it } from "vitest";
import { monthCounts } from "./timeline";
import type { Hit } from "../lib/api";

const at = (y: number, m: number, d: number): Hit => ({
  path: "/n/a.md",
  line: 1,
  kind: "note",
  date_ms: new Date(y, m - 1, d).getTime(),
  title: "",
  excerpt: "",
});

describe("monthCounts", () => {
  it("fills months with no thoughts with zero", () => {
    expect(monthCounts([at(2026, 10, 3), at(2026, 8, 20), at(2026, 10, 30)])).toEqual([
      { month: "2026-08", count: 1 },
      { month: "2026-09", count: 0 },
      { month: "2026-10", count: 2 },
    ]);
  });
  it("crosses a year", () => {
    expect(monthCounts([at(2025, 12, 1), at(2026, 1, 1)]).map((m) => m.month)).toEqual(["2025-12", "2026-01"]);
  });
  it("no thoughts, no months", () => {
    expect(monthCounts([])).toEqual([]);
  });
});
