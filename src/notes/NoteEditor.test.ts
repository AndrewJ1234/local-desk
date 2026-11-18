import { describe, expect, it } from "vitest";
import { appendText, canRemove } from "./NoteEditor";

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

describe("canRemove", () => {
  const ins = { from: 2, to: 6, text: "- a\n" };
  it("is true when unchanged", () => expect(canRemove("x\n- a\n", ins)).toBe(true));
  it("is true when text was typed after the line", () => expect(canRemove("x\n- a\nmore", ins)).toBe(true));
  it("is false when text was typed inside the line", () => expect(canRemove("x\n- Xa\n", ins)).toBe(false));
  it("is false when the doc is shorter than the end", () => expect(canRemove("x\n- a", ins)).toBe(false));
  it("is false when text was typed above the line", () => expect(canRemove("yy\nx\n- a\n", ins)).toBe(false));
});
