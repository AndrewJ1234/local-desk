import { describe, expect, it } from "vitest";
import type * as api from "../lib/api";
import { spentToday, weatherGlance } from "./glance";

const ny = [{ city: { label: "New York, NY", lat: 0, lon: 0 }, now: { temp_c: 5 } }] as unknown as api.CityWeather[];
const entry = (day: string, cents: number) => ({ id: 1, day, time: "", item: "", cents, account: "" }) as api.MoneyEntry;

describe("weatherGlance", () => {
  it("is null while loading or with no city", () => {
    expect(weatherGlance(undefined, false, "c")).toBeNull();
    expect(weatherGlance([], false, "c")).toBeNull();
  });
  it("is error when failed with no reading", () => {
    expect(weatherGlance(undefined, true, "c")).toBe("error");
  });
  it("is error when the first city has no reading", () => {
    const bad = [{ city: { label: "X" }, now: undefined }] as unknown as api.CityWeather[];
    expect(weatherGlance(bad, false, "c")).toBe("error");
  });
  it("shows first city, stale when failed", () => {
    expect(weatherGlance(ny, false, "c")).toEqual({ key: "weather", text: "5° New York" });
    expect(weatherGlance(ny, true, "c")).toMatchObject({ text: "5° New York", stale: true });
  });
});

describe("spentToday", () => {
  it("sums only today", () => {
    expect(spentToday([entry("2026-12-09", 450), entry("2026-12-08", 999)], "2026-12-09")).toBe(450);
  });
});
