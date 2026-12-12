import { beforeEach, describe, expect, it } from "vitest";
import { areaPath, clock, dayName, deg, linePath, loadUnit, moveUp, saveUnit, sky, wind } from "./weather";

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

  it("maps weather codes to icons", () => {
    expect([0, 2, 3, 45, 61, 81, 73, 95].map(sky)).toEqual(["sun", "partly", "cloud", "fog", "rain", "rain", "snow", "storm"]);
  });

  it("shows wind in mph with °F, km/h with °C", () => {
    expect(wind(18.3, "c")).toBe("18 km/h");
    expect(wind(18.3, "f")).toBe("11 mph");
  });

  it("reads HH:MM as a local clock", () => {
    const ref = new Date(2000, 0, 1, 7, 5).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
    expect(clock("07:05")).toBe(ref);
  });

  it("draws a line through values, breaking at gaps", () => {
    expect(linePath([0, 10, 5], 100, 50, (v) => 1 - v / 10)).toBe("M0.0 50.0 L50.0 0.0 L100.0 25.0");
    expect(linePath([1, null, 1], 10, 10, () => 0)).toBe("M0.0 0.0 M10.0 0.0");
    expect(linePath([], 10, 10, () => 0)).toBe("");
  });

  it("closes each unbroken run of values down to the bottom edge", () => {
    expect(areaPath([0, 10, 5], 100, 50, (v) => 1 - v / 10)).toBe("M0.0 50.0 L0.0 50.0 L50.0 0.0 L100.0 25.0 L100.0 50.0 Z");
    expect(areaPath([1, null, 1, 1], 30, 10, () => 0)).toBe("M0.0 10.0 L0.0 0.0 L0.0 10.0 Z M20.0 10.0 L20.0 0.0 L30.0 0.0 L30.0 10.0 Z");
    expect(areaPath([], 10, 10, () => 0)).toBe("");
  });

  it("moves an item up, leaving the first in place", () => {
    expect(moveUp(["a", "b", "c"], 2)).toEqual(["a", "c", "b"]);
    expect(moveUp(["a", "b"], 0)).toEqual(["a", "b"]);
  });
});
