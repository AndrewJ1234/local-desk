import { describe, expect, it } from "vitest";
import { filterNotes, newNoteName, pinnedNotes, recentNotes } from "./notesView";
import type { NoteMeta } from "./api";

const n = (path: string, modified_ms = 0): NoteMeta => ({
  path,
  rel: path.replace("/notes/", ""),
  modified_ms,
});

const notes = [n("/notes/Daily log.md", 10), n("/notes/ideas.md", 30), n("/notes/zeta.md", 20)];

describe("notesView", () => {
  it("filters case-insensitively by relative path", () => {
    expect(filterNotes(notes, "DAILY").map((x) => x.rel)).toEqual(["Daily log.md"]);
    expect(filterNotes(notes, "  ")).toEqual(notes);
  });

  it("returns the newest notes first", () => {
    expect(recentNotes(notes, 2).map((x) => x.rel)).toEqual(["ideas.md", "zeta.md"]);
  });

  it("keeps pinned order and drops missing paths", () => {
    const got = pinnedNotes(notes, ["/notes/zeta.md", "/notes/gone.md", "/notes/ideas.md"]);
    expect(got.map((x) => x.rel)).toEqual(["zeta.md", "ideas.md"]);
  });
});

describe("newNoteName", () => {
  it("trims and drops a typed .md ending", () => {
    expect(newNoteName("  Trip ideas ")).toBe("Trip ideas");
    expect(newNoteName("Trip.md")).toBe("Trip");
    expect(newNoteName("Trip.MD")).toBe("Trip");
  });

  it("is empty when nothing usable was typed", () => {
    expect(newNoteName("   ")).toBe("");
    expect(newNoteName(".md")).toBe("");
  });
});
