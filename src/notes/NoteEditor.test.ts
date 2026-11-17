import { describe, expect, it } from "vitest";
import { appendText } from "./NoteEditor";

describe("appendText", () => {
  it("adds only a final newline to an empty doc", () => {
    expect(appendText("", "- a")).toBe("- a\n");
  });
  it("adds only a final newline when the doc ends with one", () => {
    expect(appendText("x\n", "- a")).toBe("- a\n");
  });
  it("adds a leading newline when the doc does not end with one", () => {
    expect(appendText("x", "- a")).toBe("\n- a\n");
  });
});
