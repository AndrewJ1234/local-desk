import { describe, expect, it } from "vitest";
import { sceneFor } from "./scenes";
import { PIXEL_THEMES } from "./themes";

describe("sceneFor", () => {
  it("returns the bundled svg for a pixel theme", () => {
    expect(sceneFor("neon-night", true)).toMatch(/neon-night\.svg|^data:/);
  });
  it("is null when the scene is off", () => {
    expect(sceneFor("neon-night", false)).toBeNull();
  });
  it("is null for a theme without a scene", () => {
    expect(sceneFor("nord", true)).toBeNull();
  });
  it("is distinct per pixel theme", () => {
    const urls = PIXEL_THEMES.map((id) => sceneFor(id, true));
    expect(new Set(urls).size).toBe(3);
    expect(urls.every((u) => typeof u === "string")).toBe(true);
  });
});
