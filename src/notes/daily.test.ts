import { describe, expect, it } from "vitest";
import { adjacentDaily, isDailyPath, onThisDay } from "./daily";

const d = (day: string) => `/u/big-app-data/notes/daily/${day}.md`;

describe("isDailyPath", () => {
  it("reads the date of a daily page", () => {
    expect(isDailyPath(d("2026-11-06"))).toBe("2026-11-06");
  });
  it("rejects other notes", () => {
    expect(isDailyPath("/u/big-app-data/notes/ideas.md")).toBeNull();
    expect(isDailyPath("/u/big-app-data/notes/daily/notes.md")).toBeNull();
    expect(isDailyPath("/u/big-app-data/notes/daily/2026-11-06.md.bak")).toBeNull();
  });
});

describe("adjacentDaily", () => {
  const pages = [d("2026-11-06"), d("2026-11-01"), d("2026-10-28"), "/u/big-app-data/notes/ideas.md"];
  it("skips days with no page", () => {
    expect(adjacentDaily(pages, d("2026-11-06"), -1)).toBe(d("2026-11-01"));
    expect(adjacentDaily(pages, d("2026-11-01"), -1)).toBe(d("2026-10-28"));
    expect(adjacentDaily(pages, d("2026-10-28"), 1)).toBe(d("2026-11-01"));
  });
  it("works from a day that has no file yet", () => {
    expect(adjacentDaily(pages, d("2026-11-07"), -1)).toBe(d("2026-11-06"));
  });
  it("returns null at the ends", () => {
    expect(adjacentDaily(pages, d("2026-10-28"), -1)).toBeNull();
    expect(adjacentDaily(pages, d("2026-11-06"), 1)).toBeNull();
  });
});

describe("onThisDay", () => {
  const labels = (paths: string[], today: Date) => onThisDay(paths, today).map((r) => [isDailyPath(r.path), r.label]);
  it("finds a month ago and earlier years, newest first", () => {
    const paths = ["2024-12-03", "2026-11-03", "2025-12-03", "2026-12-03", "2025-12-04", "2026-10-03"].map(d);
    expect(labels(paths, new Date(2026, 11, 3))).toEqual([
      ["2026-11-03", "1 month ago"],
      ["2025-12-03", "1 year ago"],
      ["2024-12-03", "2 years ago"],
    ]);
  });
  it("ignores non-daily paths and today's own note", () => {
    expect(onThisDay(["/u/ideas.md", d("2026-12-03")], new Date(2026, 11, 3))).toEqual([]);
  });
  it("month ago wraps over the new year", () => {
    expect(labels([d("2025-12-15")], new Date(2026, 0, 15))).toEqual([["2025-12-15", "1 month ago"]]);
  });
  it("Feb 29 matches only Feb 29 in earlier years", () => {
    const paths = [d("2024-02-29"), d("2023-02-28"), d("2024-03-01")];
    expect(labels(paths, new Date(2028, 1, 29))).toEqual([["2024-02-29", "4 years ago"]]);
  });
  it("Mar 31 has no month-ago (no Feb 31)", () => {
    expect(onThisDay([d("2026-02-28"), d("2026-02-01")], new Date(2026, 2, 31))).toEqual([]);
  });
});
