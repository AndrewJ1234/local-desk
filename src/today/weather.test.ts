import { beforeEach, describe, expect, it } from "vitest";
import { dayName, deg, glyph, loadUnit, moveUp, saveUnit } from "./weather";

describe("weather view helpers", () => {
  beforeEach(() => {
    const m = new Map<string, string>();
    globalThis.localStorage = {
      getItem: (k: string) => m.get(k) ?? null,
      setItem: (k: string, v: string) => void m.set(k, String(v)),
    } as Storage;
  });

  it("converts °C to whole degrees in the chosen unit", () => {
    expect(deg(13.1, "c")).toBe(13);
    expect(deg(13.1, "f")).toBe(56);
    expect(deg(-40, "f")).toBe(-40);
    expect(deg(0, "f")).toBe(32);
  });

  it("remembers the unit, °F by default", () => {
    expect(loadUnit()).toBe("f");
    saveUnit("c");
    expect(loadUnit()).toBe("c");
  });

  it("names days from the city's date, first as Today", () => {
    expect(dayName("2026-11-21", 0)).toBe("Today");
    // 2026-11-22 is a Sunday; the reference is built in UTC, so a local-vs-UTC slip in dayName shows.
    const sunday = new Date(Date.UTC(2026, 10, 22, 12)).toLocaleDateString(undefined, { weekday: "short", timeZone: "UTC" });
    expect(dayName("2026-11-22", 1)).toBe(sunday);
  });

  it("maps weather codes to glyphs", () => {
    expect([0, 3, 45, 61, 73, 95].map(glyph)).toEqual(["☀︎", "☁︎", "≋", "☂︎", "❄︎", "ϟ"]);
  });

  it("moves an item up, leaving the first in place", () => {
    expect(moveUp(["a", "b", "c"], 2)).toEqual(["a", "c", "b"]);
    expect(moveUp(["a", "b"], 0)).toEqual(["a", "b"]);
  });
});
