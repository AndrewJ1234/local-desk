import { describe, expect, it } from "vitest";
import { lineDiff, whoLabel } from "./lineDiff";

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

describe("whoLabel", () => {
  it("maps tags to labels, unknown stays as is", () => {
    expect(whoLabel("editor")).toBe("You");
    expect(whoLabel("daily")).toBe("Capture");
    expect(whoLabel("review")).toBe("Weekly Review");
    expect(whoLabel("restore")).toBe("Restore");
    expect(whoLabel("zzz")).toBe("zzz");
  });
});
