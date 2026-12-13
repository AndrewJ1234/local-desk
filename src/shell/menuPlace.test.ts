import { describe, expect, it } from "vitest";
import { menuPlace } from "./menuPlace";

const rect = (left: number, top: number, w = 20, h = 20) => ({ left, top, right: left + w, bottom: top + h });

describe("menuPlace", () => {
  it("opens under the button, left-aligned, when it fits", () => {
    expect(menuPlace(rect(100, 10), 200, 100, 1000, 800)).toEqual({ left: 100, top: 34 });
  });
  it("right-aligns to the button when it would run past the window's right edge", () => {
    expect(menuPlace(rect(900, 10), 200, 100, 1000, 800)).toEqual({ left: 720, top: 34 });
  });
  it("never starts left of the window margin", () => {
    expect(menuPlace(rect(10, 10), 500, 100, 300, 800).left).toBe(8);
  });
  it("opens above the button when there is no room below", () => {
    expect(menuPlace(rect(100, 760), 200, 100, 1000, 800).top).toBe(656);
  });
});
