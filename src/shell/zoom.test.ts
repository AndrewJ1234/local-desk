import { describe, expect, it } from "vitest";
import { ZOOM_STEPS, parseZoom, stepZoom, toPoints } from "./zoom";

describe("zoom", () => {
  it("parseZoom keeps only known steps", () => {
    expect(parseZoom("1.25")).toBe(1.25);
    expect(parseZoom("1.3")).toBe(1);
    expect(parseZoom(null)).toBe(1);
    expect(parseZoom("abc")).toBe(1);
  });
  it("steps up and down", () => {
    expect(stepZoom(1, 1)).toBe(1.1);
    expect(stepZoom(1, -1)).toBe(0.9);
    expect(stepZoom(0.67, 1)).toBe(0.75);
  });
  it("stops at the ends", () => {
    expect(stepZoom(3, 1)).toBe(3);
    expect(stepZoom(0.5, -1)).toBe(0.5);
  });
  it("100% is a step, and every step round-trips", () => {
    expect(ZOOM_STEPS).toContain(1);
    for (let i = 1; i < ZOOM_STEPS.length - 1; i++) {
      expect(stepZoom(stepZoom(ZOOM_STEPS[i], 1), -1)).toBe(ZOOM_STEPS[i]);
    }
  });
  it("toPoints scales CSS pixels by the zoom", () => {
    expect(toPoints(100, 1.5)).toBe(150);
    expect(toPoints(100, 0.75)).toBe(75);
  });
});
