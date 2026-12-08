import { describe, expect, it } from "vitest";
import { gridRange, layout, nowOffset } from "./dayGrid";

const day = new Date(2026, 11, 7);
const at = (h: number, m = 0, dd = 7) => new Date(2026, 11, dd, h, m).getTime();
const ev = (id: string, s: number, e: number, all_day = false) => ({ id, start_ms: s, end_ms: e, all_day });

describe("gridRange", () => {
  it("defaults to 8-20", () => {
    expect(gridRange([], day)).toEqual({ startHour: 8, endHour: 20 });
  });
  it("widens start to whole hour", () => {
    expect(gridRange([ev("a", at(7, 15), at(8))], day)).toEqual({ startHour: 7, endHour: 20 });
  });
  it("widens end to whole hour", () => {
    expect(gridRange([ev("a", at(20), at(21, 30))], day).endHour).toBe(22);
  });
  it("ignores all-day events", () => {
    expect(gridRange([ev("a", at(0), at(24), true)], day)).toEqual({ startHour: 8, endHour: 20 });
  });
});

describe("layout", () => {
  it("clips an event crossing midnight into the day", () => {
    const l = layout([ev("a", at(23, 0, 6), at(1))], day);
    expect(l.range.startHour).toBe(0);
    expect(l.blocks[0].top).toBe(0);
    expect(l.blocks[0].height).toBeCloseTo(1 / 20); // 0..1h of 0..20
  });
  it("clips an event running past midnight at the end", () => {
    const l = layout([ev("a", at(23), at(2, 0, 8))], day);
    expect(l.range.endHour).toBe(24);
    expect(l.blocks[0].top + l.blocks[0].height).toBeCloseTo(1);
  });
  it("drops events outside the day", () => {
    expect(layout([ev("a", at(10, 0, 6), at(11, 0, 6))], day).blocks).toEqual([]);
  });
  it("puts overlapping events in side-by-side columns", () => {
    const l = layout([ev("a", at(10), at(11)), ev("b", at(10, 30), at(11, 30)), ev("c", at(12), at(13))], day);
    const by = Object.fromEntries(l.blocks.map((b) => [b.id, b]));
    expect([by.a.cols, by.b.cols, by.c.cols]).toEqual([2, 2, 1]);
    expect([by.a.col, by.b.col, by.c.col]).toEqual([0, 1, 0]);
  });
  it("places blocks by wall-clock hour on every day of the year (DST-safe)", () => {
    for (let n = 0; n < 366; n++) {
      const d = new Date(2026, 0, 1 + n);
      const s = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 9, 0).getTime();
      const e = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 10, 0).getTime();
      const b = layout([ev("a", s, e)], d).blocks[0];
      expect(b.top).toBeCloseTo(1 / 12);
      expect(b.height).toBeCloseTo(1 / 12);
    }
  });
  it("sends all-day events to allDay", () => {
    const l = layout([ev("a", at(0), at(24), true)], day);
    expect(l.allDay).toEqual(["a"]);
    expect(l.blocks).toEqual([]);
  });
  it("gives zero-length events 15 minutes", () => {
    const l = layout([ev("a", at(10), at(10))], day);
    expect(l.blocks[0].height).toBeCloseTo(0.25 / 12);
  });
});

describe("nowOffset", () => {
  const r = { startHour: 8, endHour: 20 };
  it("is 0.5 at 14:00", () => expect(nowOffset(new Date(2026, 11, 7, 14), r)).toBe(0.5));
  it("is null outside", () => expect(nowOffset(new Date(2026, 11, 7, 21), r)).toBeNull());
});
