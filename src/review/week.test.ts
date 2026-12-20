import { describe, expect, it } from "vitest";
import { isoWeek, mondayOf, shiftWeek, weekDays, weekTitle } from "./week";

const d = (y: number, m: number, day: number) => new Date(y, m - 1, day);

describe("week maths", () => {
  it("isoWeek matches the Rust week_label", () => {
    expect(isoWeek(d(2026, 12, 14))).toBe("2026-W51");
    expect(isoWeek(d(2026, 12, 28))).toBe("2026-W53");
    expect(isoWeek(d(2027, 1, 4))).toBe("2027-W01");
  });
  it("mondayOf maps Sunday back to its Monday", () => {
    expect(mondayOf(d(2026, 12, 20))).toEqual(d(2026, 12, 14));
    expect(mondayOf(d(2026, 12, 14))).toEqual(d(2026, 12, 14));
  });
  it("weekTitle repeats the month only when it changes", () => {
    expect(weekTitle(d(2026, 12, 14))).toBe("Week of Dec 14 – 20");
    expect(weekTitle(d(2026, 11, 30))).toBe("Week of Nov 30 – Dec 6");
  });
  it("weekDays survives the US DST-end week", () => {
    const days = weekDays(d(2026, 10, 26));
    expect(new Set(days).size).toBe(7);
    expect(days[0]).toBe("2026-10-26");
    expect(days[6]).toBe("2026-11-01");
  });
  it("shiftWeek stops at the current week", () => {
    const today = d(2026, 12, 19);
    const monday = mondayOf(today);
    expect(shiftWeek(monday, 1, today)).toBeNull();
    expect(shiftWeek(monday, -1, today)).toEqual(d(2026, 12, 7));
  });
});
