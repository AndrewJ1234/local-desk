import { describe, expect, it } from "vitest";
import { adjacentDaily, isDailyPath } from "./daily";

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
