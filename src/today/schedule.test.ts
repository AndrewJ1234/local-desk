import { describe, expect, it } from "vitest";
import { dayBlocks, dayWindow, hourSpan, onDay, viewDays } from "./schedule";

const at = (d: number, h: number, m = 0) => new Date(2026, 11, d, h, m).getTime();
const ev = (d: number, s: number, e: number) => ({ start_ms: at(d, s), end_ms: at(d, e) });
const fri = new Date(2026, 11, 11, 13, 30); // Friday Dec 11 2026

describe("viewDays", () => {
  it("day is today's midnight", () => {
    expect(viewDays("day", fri)).toEqual([new Date(2026, 11, 11)]);
  });
  it("week runs Monday to Sunday", () => {
    const w = viewDays("week", fri);
    expect(w).toHaveLength(7);
    expect(w[0]).toEqual(new Date(2026, 11, 7));
    expect(w[6]).toEqual(new Date(2026, 11, 13));
  });
  it("week from a Sunday starts the Monday before", () => {
    expect(viewDays("week", new Date(2026, 11, 13))[0]).toEqual(new Date(2026, 11, 7));
  });
  it("month covers whole weeks around the month", () => {
    const m = viewDays("month", fri); // Dec 1 2026 is a Tuesday, Dec 31 a Thursday
    expect(m[0]).toEqual(new Date(2026, 10, 30));
    expect(m).toHaveLength(35);
    expect(m[m.length - 1]).toEqual(new Date(2027, 0, 3));
  });
});

describe("hourSpan", () => {
  const day = [new Date(2026, 11, 11)];
  it("defaults to 8 am to 6 pm", () => {
    expect(hourSpan([], day)).toEqual([8, 18]);
    expect(hourSpan([ev(11, 9, 10)], day)).toEqual([8, 18]);
  });
  it("stretches for early and late events", () => {
    expect(hourSpan([ev(11, 7, 8), { start_ms: at(11, 19), end_ms: at(11, 20, 30) }], day)).toEqual([7, 21]);
  });
  it("ignores events on other days", () => {
    expect(hourSpan([ev(12, 5, 6)], day)).toEqual([8, 18]);
  });
});

describe("dayWindow", () => {
  it("starts at this hour and shows at least 3 hours ahead", () => {
    expect(dayWindow(fri)).toEqual([13, 17]);
    expect(dayWindow(new Date(2026, 11, 11, 9, 0))).toEqual([9, 13]);
  });
  it("stays 4 hours tall late in the evening", () => {
    expect(dayWindow(new Date(2026, 11, 11, 22, 40))).toEqual([20, 24]);
  });
});

describe("dayBlocks", () => {
  const day = new Date(2026, 11, 11);
  it("places separate events in one lane", () => {
    const b = dayBlocks([ev(11, 9, 10), ev(11, 12, 13)], day);
    expect(b.map((x) => [x.start, x.end, x.lane, x.lanes])).toEqual([
      [9, 10, 0, 1],
      [12, 13, 0, 1],
    ]);
  });
  it("puts overlapping events side by side", () => {
    const b = dayBlocks([ev(11, 9, 11), ev(11, 10, 12), ev(11, 11, 12)], day);
    expect(b.map((x) => [x.lane, x.lanes])).toEqual([
      [0, 2],
      [1, 2],
      [0, 2],
    ]);
  });
  it("clips events that cross midnight and skips other days", () => {
    const b = dayBlocks([{ start_ms: at(10, 22), end_ms: at(11, 2) }, ev(12, 9, 10)], day);
    expect(b.map((x) => [x.start, x.end])).toEqual([[0, 2]]);
  });
  it("clips to a window and lays out lanes only among events inside it", () => {
    const b = dayBlocks([{ start_ms: at(11, 12), end_ms: at(11, 13, 30) }, ev(11, 13, 15)], day, 14, 18);
    expect(b.map((x) => [x.start, x.end, x.lane, x.lanes])).toEqual([[14, 15, 0, 1]]);
  });
  it("keeps a sliver at the window edge visible and inside the window", () => {
    const b = dayBlocks([{ start_ms: at(11, 16, 58), end_ms: at(11, 18) }], day, 13, 17);
    expect([b[0].start, b[0].end]).toEqual([16.75, 17]);
  });
  it("gives zero-length events a visible height", () => {
    expect(dayBlocks([ev(11, 9, 9)], day)[0].end).toBe(9.25);
  });
});

describe("onDay", () => {
  it("keeps events touching the day, in order", () => {
    const e = [ev(11, 14, 15), ev(11, 9, 10), ev(12, 9, 10)];
    expect(onDay(e, new Date(2026, 11, 11)).map((x) => x.start_ms)).toEqual([at(11, 9), at(11, 14)]);
  });
});
