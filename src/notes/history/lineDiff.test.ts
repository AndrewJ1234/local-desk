import { describe, expect, it } from "vitest";
import { lineDiff, versionTime, whoLabel } from "./lineDiff";

describe("lineDiff", () => {
  it("marks identical text as same", () => {
    expect(lineDiff("a\nb", "a\nb")).toEqual([
      { text: "a", kind: "same" },
      { text: "b", kind: "same" },
    ]);
  });
  it("puts a changed line as gone then back, in place", () => {
    expect(lineDiff("a\nnew\nc", "a\nold\nc")).toEqual([
      { text: "a", kind: "same" },
      { text: "new", kind: "gone" },
      { text: "old", kind: "back" },
      { text: "c", kind: "same" },
    ]);
  });
  it("empty current: everything comes back", () => {
    expect(lineDiff("", "a\nb")).toEqual([
      { text: "a", kind: "back" },
      { text: "b", kind: "back" },
    ]);
  });
  it("empty version: everything goes", () => {
    expect(lineDiff("a\nb", "")).toEqual([
      { text: "a", kind: "gone" },
      { text: "b", kind: "gone" },
    ]);
  });
  it("both empty: nothing", () => {
    expect(lineDiff("", "")).toEqual([]);
  });
});

describe("lineDiff edge cases", () => {
  it("handles duplicate lines", () => {
    expect(lineDiff("a\na\nb", "a\nb\na")).toEqual([
      { text: "a", kind: "same" },
      { text: "a", kind: "gone" },
      { text: "b", kind: "same" },
      { text: "a", kind: "back" },
    ]);
  });
  it("a trailing newline is an empty last line", () => {
    expect(lineDiff("a\n", "a")).toEqual([
      { text: "a", kind: "same" },
      { text: "", kind: "gone" },
    ]);
  });
});

describe("whoLabel", () => {
  it("maps tags to labels, unknown stays as is", () => {
    expect(whoLabel("editor")).toBe("You");
    expect(whoLabel("daily")).toBe("Capture");
    expect(whoLabel("review")).toBe("Weekly Review");
    expect(whoLabel("restore")).toBe("Restore");
    expect(whoLabel("zzz")).toBe("zzz");
  });
});

describe("versionTime", () => {
  it("shows month, day and 24h time", () => {
    expect(versionTime("2026-12-20T10:42:33")).toBe("Dec 20, 10:42");
    expect(versionTime("2026-01-05T09:05:00")).toBe("Jan 5, 09:05");
  });
  it("falls back to the raw text", () => {
    expect(versionTime("nope")).toBe("nope");
  });
});
