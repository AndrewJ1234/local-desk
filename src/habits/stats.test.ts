import { describe, expect, it } from "vitest";
import type { Habit, UsageRow } from "../lib/api";
import { addDays, bestStreak, duration, iso, markedRow, measuredRow, periodDays, streak, topSentence, trend } from "./stats";

const TODAY = new Date(2026, 10, 8); // Sunday, Nov 8 2026
const habit = (h: Partial<Habit>): Habit => ({
  id: 1,
  name: "H",
  note: "",
  kind: "marked",
  rhythm: "daily",
  goal: 7,
  direction: null,
  limit_min: null,
  targets: [],
  archived: false,
  ...h,
});
const marksOf = (id: number, days: string[]) => new Set(days.map((d) => `${id}:${d}`));
const use = (day: string, domain: string, minutes: number): UsageRow => ({
  day,
  app: "Google Chrome",
  domain,
  seconds: minutes * 60,
});

describe("periodDays", () => {
  it("weeks start on Monday", () => {
    const w = periodDays("week", TODAY);
    expect(w[0]).toBe("2026-11-02");
    expect(w[6]).toBe("2026-11-08");
    expect(periodDays("today", TODAY)).toEqual(["2026-11-08"]);
    expect(periodDays("month", TODAY)).toHaveLength(30);
  });
});

describe("markedRow", () => {
  it("Active goal 5, done Mon/Wed/Sun: 3 of 5, needs work", () => {
    const h = habit({ id: 1, goal: 5 });
    const r = markedRow(h, marksOf(1, ["2026-11-02", "2026-11-04", "2026-11-08"]), "week", TODAY);
    expect(r.dots).toEqual([true, false, true, false, false, false, true]);
    expect([r.done, r.target, r.needsWork]).toEqual([3, 5, true]);
  });
  it("Stretching 6 of 7 is going well; Skincare 5 of 7 too", () => {
    const week = periodDays("week", TODAY);
    expect(markedRow(habit({}), marksOf(1, week.filter((_, i) => i !== 3)), "week", TODAY).needsWork).toBe(false);
    expect(markedRow(habit({}), marksOf(1, week.filter((_, i) => i !== 2 && i !== 5)), "week", TODAY).needsWork).toBe(false);
  });
  it("Monday morning with nothing marked yet is not a failure", () => {
    const monday = new Date(2026, 10, 2);
    expect(markedRow(habit({ goal: 5 }), new Set(), "week", monday).needsWork).toBe(false);
  });
  it("weekly habit marked Thursday is done", () => {
    const r = markedRow(habit({ rhythm: "weekly", goal: 1 }), marksOf(1, ["2026-11-05"]), "week", TODAY);
    expect([r.done, r.target, r.needsWork]).toEqual([1, 1, false]);
  });
  it("month and year show a count, no dots", () => {
    const m = marksOf(1, ["2026-11-02", "2026-11-04"]);
    const month = markedRow(habit({}), m, "month", TODAY);
    expect([month.dots, month.done, month.target]).toEqual([[], 2, 30]);
    expect(markedRow(habit({ rhythm: "weekly", goal: 1 }), m, "year", TODAY).dots).toEqual([]);
  });
});

describe("measuredRow", () => {
  it("less: more Instagram than last week needs work", () => {
    const h = habit({ kind: "measured", direction: "less", targets: ["instagram.com"] });
    const usage = [use("2026-11-03", "instagram.com", 300), use("2026-10-27", "instagram.com", 260)];
    const r = measuredRow(h, usage, "week", TODAY);
    expect(r.minutes).toBe(300);
    expect(r.needsWork).toBe(true);
  });
  it("limit: one day over is fine, two days over needs work", () => {
    const h = habit({ kind: "measured", direction: "limit", limit_min: 30, targets: ["x.com", "twitter.com"] });
    const one = [use("2026-11-03", "x.com", 48), use("2026-11-04", "twitter.com", 20)];
    expect(measuredRow(h, one, "week", TODAY).needsWork).toBe(false);
    const two = [...one, use("2026-11-07", "x.com", 55)];
    expect(measuredRow(h, two, "week", TODAY).needsWork).toBe(true);
  });
  it("matches apps by name when there is no site", () => {
    const h = habit({ kind: "measured", direction: "more", targets: ["Code"] });
    const rows: UsageRow[] = [{ day: "2026-11-05", app: "Code", domain: "", seconds: 3600 }];
    expect(measuredRow(h, rows, "week", TODAY).minutes).toBe(60);
  });
  it("counts a big-app Code row by its project folder name", () => {
    const h = habit({ kind: "measured", direction: "more", targets: ["big-app · Code"] });
    const rows: UsageRow[] = [{ day: "2026-11-05", app: "big-app · Code", domain: "big-app", seconds: 3600 }];
    expect(measuredRow(h, rows, "week", TODAY).minutes).toBe(60);
  });
  it("counts a big-app Browser row by its site", () => {
    const h = habit({ kind: "measured", direction: "less", targets: ["instagram.com"] });
    const rows: UsageRow[] = [{ day: "2026-11-05", app: "big-app · Browser", domain: "instagram.com", seconds: 1800 }];
    expect(measuredRow(h, rows, "week", TODAY).minutes).toBe(30);
  });
  it("still counts a Chrome row by its site", () => {
    const h = habit({ kind: "measured", direction: "less", targets: ["x.com"] });
    const rows: UsageRow[] = [{ day: "2026-11-05", app: "Google Chrome", domain: "x.com", seconds: 600 }];
    expect(measuredRow(h, rows, "week", TODAY).minutes).toBe(10);
  });
  it("a row with an empty domain does not match an empty target", () => {
    const h = habit({ kind: "measured", direction: "more", targets: [""] });
    const rows: UsageRow[] = [{ day: "2026-11-05", app: "Google Chrome", domain: "", seconds: 3600 }];
    expect(measuredRow(h, rows, "week", TODAY).minutes).toBe(0);
  });
});

describe("topSentence", () => {
  it("two worst to work on, one going well", () => {
    const s = topSentence([
      { name: "Active", needsWork: true, score: 0.4 },
      { name: "Instagram", needsWork: true, score: 0.9 },
      { name: "Skincare", needsWork: true, score: 0.1 },
      { name: "Stretching", needsWork: false, score: -0.5 },
      { name: "X", needsWork: false, score: -0.1 },
    ]);
    expect(s).toEqual({ work: ["Instagram", "Active"], well: "Stretching" });
  });
  it("everything on track", () => {
    expect(topSentence([{ name: "A", needsWork: false, score: 0 }]).work).toEqual([]);
  });
});

describe("streak", () => {
  it("daily: Fri and Sat marked, Sunday not yet → 2", () => {
    expect(streak(habit({}), marksOf(1, ["2026-11-06", "2026-11-07"]), TODAY)).toBe(2);
  });
  it("weekly: four weeks in a row → 4", () => {
    const days = ["2026-11-05", "2026-10-29", "2026-10-22", "2026-10-15"];
    expect(streak(habit({ rhythm: "weekly" }), marksOf(1, days), TODAY)).toBe(4);
  });
});

describe("bestStreak", () => {
  const run = (end: string, n: number) => {
    const [y, m, d] = end.split("-").map(Number);
    return Array.from({ length: n }, (_, i) => iso(addDays(new Date(y, m - 1, d), -i)));
  };
  it("no marks → 0", () => {
    expect(bestStreak(habit({}), marksOf(1, []), TODAY)).toBe(0);
  });
  it("one run of 3 days, ended a while ago", () => {
    expect(bestStreak(habit({}), marksOf(1, run("2026-11-03", 3)), TODAY)).toBe(3);
  });
  it("older run of 5 beats current run of 2", () => {
    const days = [...run("2026-10-10", 5), ...run("2026-11-07", 2)];
    const marks = marksOf(1, days);
    expect(bestStreak(habit({}), marks, TODAY)).toBe(5);
    expect(streak(habit({}), marks, TODAY)).toBe(2);
  });
  it("weekly: older 3-week run beats current 1-week run", () => {
    const days = ["2026-09-30", "2026-10-07", "2026-10-14", "2026-11-05"];
    expect(bestStreak(habit({ rhythm: "weekly" }), marksOf(1, days), TODAY)).toBe(3);
  });
  it("best >= current", () => {
    const marks = marksOf(1, run("2026-11-08", 4));
    expect(bestStreak(habit({}), marks, TODAY)).toBe(4);
    expect(bestStreak(habit({}), marks, TODAY)).toBeGreaterThanOrEqual(streak(habit({}), marks, TODAY));
  });
});

describe("trend", () => {
  it("12 weeks of stretching going up", () => {
    const perWeek = [3, 4, 4, 5, 4, 5, 6, 5, 6, 6, 7, 6];
    const days: string[] = [];
    perWeek.forEach((n, i) => {
      const monday = addDays(new Date(2026, 10, 2), -7 * (11 - i));
      for (let k = 0; k < n; k++) days.push(iso(addDays(monday, k)));
    });
    const t = trend(habit({}), marksOf(1, days), [], "12w", TODAY);
    expect(t.points.map((p) => p.value)).toEqual(perWeek);
    expect(t.avg?.toFixed(1)).toBe("5.1");
    expect([t.lately, t.before]).toEqual([6.25, 4.5]);
    expect(t.good).toBe(true);
    expect(t.sentence).toBe("Up. 6.3 days a week lately, from 4.5.");
  });
  it("limit habit under its limit", () => {
    const h = habit({ kind: "measured", direction: "limit", limit_min: 30, targets: ["x.com"] });
    const usage = [use("2026-11-03", "x.com", 20 * 7)];
    const t = trend(h, new Set(), usage, "12w", TODAY);
    expect(t.good).toBe(true);
    expect(t.sentence).toMatch(/^Under your limit: \d+ min a day\.$/);
  });
  it("empty data says so, with no average", () => {
    const t = trend(habit({}), new Set(), [], "12w", TODAY);
    expect(t.avg).toBeNull();
    expect(t.sentence).toBe("No data yet.");
  });
});

describe("duration", () => {
  it("never shows 60 minutes", () => {
    expect(duration(119.98)).toBe("2h 00m");
    expect(duration(59.9)).toBe("1h 00m");
    expect(duration(45)).toBe("45 min");
  });
});
