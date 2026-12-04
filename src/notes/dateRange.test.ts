import { describe, expect, it } from "vitest";
import { dateRange } from "./dateRange";

const now = new Date(2026, 10, 6, 15, 0); // Fri 6 Nov 2026, 15:00 local

describe("dateRange", () => {
  it("any time has no bounds", () => {
    expect(dateRange("any", now)).toEqual({});
  });
  it("today starts at local midnight", () => {
    expect(dateRange("today", now)).toEqual({ fromMs: new Date(2026, 10, 6).getTime(), toMs: now.getTime() });
  });
  it("this week starts on Monday", () => {
    expect(dateRange("week", now).fromMs).toBe(new Date(2026, 10, 2).getTime());
  });
  it("a Sunday belongs to the week that started the Monday before", () => {
    expect(dateRange("week", new Date(2026, 10, 8, 9)).fromMs).toBe(new Date(2026, 10, 2).getTime());
  });
  it("this month starts on the 1st", () => {
    expect(dateRange("month", now).fromMs).toBe(new Date(2026, 10, 1).getTime());
  });
  it("last 3 months goes back 3 calendar months", () => {
    expect(dateRange("3months", now).fromMs).toBe(new Date(2026, 7, 6, 15, 0).getTime());
  });
  it("a custom range covers both whole days", () => {
    const r = dateRange({ from: new Date(2026, 9, 1, 12), to: new Date(2026, 9, 3, 8) }, now);
    expect(r).toEqual({ fromMs: new Date(2026, 9, 1).getTime(), toMs: new Date(2026, 9, 3, 23, 59, 59, 999).getTime() });
  });
});
