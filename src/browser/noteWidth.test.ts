import { describe, expect, it } from "vitest";
import { clampNoteWidth } from "./noteWidth";

describe("clampNoteWidth", () => {
  it("keeps a width inside the limits", () => expect(clampNoteWidth(360, 1200)).toBe(360));
  it("raises a small width to 240", () => expect(clampNoteWidth(100, 1200)).toBe(240));
  it("caps at 60 % of the row", () => expect(clampNoteWidth(900, 1000)).toBe(600));
  it("minimum wins on a narrow row", () => expect(clampNoteWidth(300, 300)).toBe(240));
});
