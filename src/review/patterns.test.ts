import { describe, expect, it } from "vitest";
import type { Habit, MoneyEntry, UsageRow } from "../lib/api";
import type { WeekData } from "./numbers";
import { findFacts } from "./patterns";

const MON = new Date(2026, 11, 14);
const TODAY = new Date(2026, 11, 20); // Sunday: full week
const h = (o: Partial<Habit>): Habit => ({
  id: 1, name: "x", note: "", kind: "marked", rhythm: "daily", goal: 5,
  direction: null, limit_min: null, targets: [], archived: false, ...o,
});
const u = (day: string, app: string, min: number): UsageRow => ({ day, app, domain: "", seconds: min * 60 });
const e = (id: number, day: string, cents: number): MoneyEntry =>
  ({ id, day, time: "10:00", item: "x", cents, account: "card", owed_by: "" });
const mk = (id: number, ...days: number[]) => days.map((d) => `${id}:2026-12-${d}`);
const data = (o: Partial<WeekData> = {}): WeekData => ({
  habits: [], marks: new Set(), usage: [], entries: [], budgetCents: null, counts: [], ...o,
});

const read = h({ id: 2, name: "Read", goal: 5 });
const yt = h({ id: 3, name: "YouTube", kind: "measured", direction: "limit", limit_min: 30, targets: ["yt"] });
const social = h({ id: 4, name: "Social", kind: "measured", direction: "less", targets: ["soc"] });
const coding = h({ id: 5, name: "Coding", kind: "measured", direction: "limit", limit_min: 10000, targets: ["Code"] });
const sleep = h({ id: 6, name: "Sleep", goal: 7 });

describe("findFacts", () => {
  it("quiet week gives nothing", () => {
    expect(findFacts(data(), MON, TODAY)).toEqual([]);
    expect(findFacts(data({ habits: [read], marks: new Set(mk(2, 14, 15, 16, 17)) }), MON, TODAY)).toEqual([]);
  });
  it("rule 1: habit kept under half", () => {
    expect(findFacts(data({ habits: [read], marks: new Set(mk(2, 14)) }), MON, TODAY)).toEqual(["Read: kept 1 of 5 this week."]);
  });
  it("rule 2: over weekly limit", () => {
    const d = data({ habits: [yt], usage: [u("2026-12-15", "yt", 250)] });
    expect(findFacts(d, MON, TODAY)).toEqual(["YouTube: 250 min this week, over its 210 min weekly limit."]);
  });
  it("rule 3: less habit up on last week", () => {
    const d = data({ habits: [social], usage: [u("2026-12-15", "soc", 100), u("2026-12-09", "soc", 50)] });
    expect(findFacts(d, MON, TODAY)).toEqual(["Social: 100 min this week, up from 50."]);
  });
  it("rule 4: focus time change over 30%", () => {
    const d = data({ habits: [coding], usage: [u("2026-12-15", "Code", 600), u("2026-12-09", "Code", 300)] });
    expect(findFacts(d, MON, TODAY)).toEqual(["Focus time up 100% on last week (10h 00m vs 5h 00m)."]);
    const down = data({ habits: [coding], usage: [u("2026-12-15", "Code", 100), u("2026-12-09", "Code", 300)] });
    expect(findFacts(down, MON, TODAY)).toEqual(["Focus time down 67% on last week (1h 40m vs 5h 00m)."]);
    const small = data({ habits: [coding], usage: [u("2026-12-15", "Code", 120), u("2026-12-09", "Code", 100)] });
    expect(findFacts(small, MON, TODAY)).toEqual([]);
  });
  it("rule 5: spending over weekly share of budget", () => {
    const d = data({ entries: [e(1, "2026-12-15", 30000)], budgetCents: 120000 });
    expect(findFacts(d, MON, TODAY)).toEqual(["Spent $300 this week; weekly share of budget is $271."]);
    expect(findFacts(data({ entries: [e(1, "2026-12-15", 30000)] }), MON, TODAY)).toEqual([]);
  });
  it("rule 6: marked habit missed on limit-over days", () => {
    const d = data({
      habits: [sleep, yt],
      marks: new Set(mk(6, 14, 15, 16, 17, 18)),
      usage: [u("2026-12-19", "yt", 100), u("2026-12-20", "yt", 100)],
    });
    expect(findFacts(d, MON, TODAY)).toEqual(["Sleep was missed on 2 days when YouTube was over its limit."]);
  });
  it("caps at 5 with rule order as priority", () => {
    const d = data({
      habits: [read, yt, social, coding, sleep],
      marks: new Set([...mk(2, 14), ...mk(6, 14, 15, 16, 17, 18)]),
      usage: [
        u("2026-12-19", "yt", 100), u("2026-12-20", "yt", 100), u("2026-12-15", "yt", 100),
        u("2026-12-15", "soc", 100), u("2026-12-09", "soc", 50),
        u("2026-12-15", "Code", 600), u("2026-12-09", "Code", 300),
      ],
      entries: [e(1, "2026-12-15", 30000)],
      budgetCents: 120000,
    });
    const f = findFacts(d, MON, TODAY);
    expect(f).toHaveLength(5);
    expect(f[0]).toBe("Read: kept 1 of 5 this week.");
    expect(f[4]).toBe("Spent $300 this week; weekly share of budget is $271.");
  });
});
