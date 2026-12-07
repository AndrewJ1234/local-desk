import { describe, expect, it } from "vitest";
import { TOUR_STEPS, escSkips, placeFor } from "./tour";

const view = { w: 1000, h: 800 }, pop = { w: 300, h: 120 };
const rect = (x: number, y: number, w: number, h: number) => ({ x, y, left: x, top: y, width: w, height: h, right: x + w, bottom: y + h }) as DOMRect;

describe("tour", () => {
  it("has the five steps in spec order", () => {
    expect(TOUR_STEPS.map((s) => s.anchor)).toEqual([
      ".workspace-tabs", ".workspace-tabs", ".sidebar",
      ".workspace.active .dv-tabs-and-actions-container", ".workspace-settings",
    ]);
    expect(TOUR_STEPS[3].workspace).toBe("code");
    expect(TOUR_STEPS[4].body).toContain("⌘,");
  });
  it("places below the target", () => expect(placeFor(rect(100, 10, 200, 40), pop, view)).toEqual({ top: 58, left: 100 }));
  it("clamps at the right edge", () => expect(placeFor(rect(900, 10, 40, 40), pop, view).left).toBe(688));
  it("flips above near the bottom", () => expect(placeFor(rect(100, 740, 200, 40), pop, view).top).toBe(612));
  it("centers when the target is missing", () => expect(placeFor(null, pop, view)).toEqual({ top: 64, left: 350 }));
  it("Esc skips unless prevented or inside an input/menu/dialog", () => {
    const inside = { closest: () => ({}) }, outside = { closest: () => null };
    expect(escSkips(outside, false)).toBe(true);
    expect(escSkips(null, false)).toBe(true);
    expect(escSkips(outside, true)).toBe(false);
    expect(escSkips(inside, false)).toBe(false);
  });
});
