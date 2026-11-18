import { describe, expect, it } from "vitest";
import { HIDDEN, paletteScore } from "./score";

const tab = `GitHub — Work${HIDDEN}tab12`;

describe("paletteScore", () => {
  it("matches only the text, never the hidden kind or id", () => {
    expect(paletteScore(tab, "tab")).toBe(0);
    expect(paletteScore(tab, "12")).toBe(0);
    expect(paletteScore(tab, "a")).toBe(0);
  });
  it("scores a substring above letters in order", () => {
    expect(paletteScore(tab, "git")).toBe(1);
    expect(paletteScore(tab, "GHW")).toBe(0.5);
  });
  it("keeps fuzzy matching for commands (no separator)", () => {
    expect(paletteScore("New terminal", "nt")).toBe(0.5);
    expect(paletteScore("New terminal", "term")).toBe(1);
  });
  it("matches everything for a blank search", () => {
    expect(paletteScore(tab, "  ")).toBe(1);
  });
});
