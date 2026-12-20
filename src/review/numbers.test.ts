import { describe, expect, it } from "vitest";
import type { Habit, MoneyEntry, UsageRow } from "../lib/api";
import { markedRow } from "../habits/stats";
import { focusTargets, habitRows, heatmap, isEmpty, topSpending, weekNumbers, type WeekData } from "./numbers";

const MON = new Date(2026, 11, 14);
const TODAY = new Date(2026, 11, 20); // Sunday: full week
const h = (o: Partial<Habit>): Habit => ({
  id: 1, name: "x", note: "", kind: "marked", rhythm: "daily", goal: 5,
  direction: null, limit_min: null, targets: [], archived: false, ...o,
});
const coding = h({ id: 1, name: "Coding", kind: "measured", direction: "more", targets: ["Code"] });
const daily = h({ id: 2, name: "Read", goal: 5 });
const yt = h({ id: 3, name: "YouTube", kind: "measured", direction: "limit", limit_min: 30, targets: ["youtube.com"] });
const u = (day: string, app: string, min: number, domain = ""): UsageRow => ({ day, app, domain, seconds: min * 60 });
const e = (id: number, day: string, item: string, cents: number): MoneyEntry =>
  ({ id, day, time: "10:00", item, cents, account: "card", owed_by: "" });

const data = (o: Partial<WeekData> = {}): WeekData => ({
  habits: [coding, daily, yt],
  marks: new Set(["2:2026-12-14", "2:2026-12-15", "2:2026-12-16", "2:2026-12-17"]),
  usage: [
    u("2026-12-15", "Code", 600),
    u("2026-12-09", "Code", 300),
    u("2026-12-16", "Safari", 100, "youtube.com"),
    u("2026-12-17", "Safari", 20, "youtube.com"),
    u("2026-12-17", "Mail", 5),
    u("2026-12-17", "Notes", 4),
    u("2026-12-17", "Slack", 3),
    u("2026-12-17", "Figma", 2),
  ],
  entries: [
    e(1, "2026-12-02", "Rent bit", 55700),
    e(2, "2026-12-15", "Lunch", 10000),
    e(3, "2026-12-16", "Shoes", 15000),
    e(4, "2026-12-17", "Coffee", 10300),
  ],
  budgetCents: 120000,
  counts: [{ day: "2026-12-15", captures: 4, notes: 9 }, { day: "2026-12-09", captures: 1, notes: 2 }],
  ...o,
});
const empty: WeekData = { habits: [], marks: new Set(), usage: [], entries: [], budgetCents: null, counts: [] };

describe("weekNumbers", () => {
  it("focus time compares with last week", () => {
    const s = weekNumbers(data(), MON, TODAY)[0];
    expect(s.value).toBe("10h 00m");
    expect(s.change).toBe("+100%");
    expect(s.sentence).toBe("Up 100% on last week.");
  });
  it("ideas captured", () => {
    const s = weekNumbers(data(), MON, TODAY)[1];
    expect(s.value).toBe("4");
    expect(s.sentence).toBe("9 notes edited");
  });
  it("habits kept equals the sum of habitRows", () => {
    const rows = habitRows(data(), MON, TODAY);
    const done = rows.reduce((s, r) => s + r.done, 0);
    const target = rows.reduce((s, r) => s + r.target, 0);
    const s = weekNumbers(data(), MON, TODAY)[2];
    expect(s.value).toBe(`${done}/${target}`);
    expect(s.sentence).toBe(`Kept ${Math.round((done / target) * 100)}% of goals.`);
  });
  it("marked row matches markedRow", () => {
    const r = habitRows(data(), MON, TODAY).find((x) => x.name === "Read")!;
    const m = markedRow(daily, data().marks, "week", TODAY);
    expect([r.done, r.target, r.dots]).toEqual([m.done, m.target, m.dots]);
  });
  it("spent sentence with and without budget", () => {
    expect(weekNumbers(data(), MON, TODAY)[3].value).toBe("$353");
    expect(weekNumbers(data(), MON, TODAY)[3].sentence).toBe("$353 this week · $910 of $1,200 this month");
    expect(weekNumbers(data({ budgetCents: null }), MON, TODAY)[3].sentence).toBe("3 purchases");
  });
  it("empty data", () => {
    expect(isEmpty(empty, MON)).toBe(true);
    expect(isEmpty(data(), MON)).toBe(false);
    for (const s of weekNumbers(empty, MON, TODAY)) {
      expect(s.change).toBeNull();
      expect(s.prev).toBeNull();
    }
  });
});

describe("changes and copy", () => {
  it("every number shows its change vs last week", () => {
    const withPrevSpend = data({ entries: [...data().entries, e(5, "2026-12-08", "Old", 10000)] });
    const [, ideas, habits, spent] = weekNumbers(withPrevSpend, MON, TODAY);
    expect(ideas.change).toBe("+300%");
    expect(habits.change).toBe("+38%"); // 11 hits vs 8
    expect(spent.change).toBe("+253%");
    expect(ideas.prev).not.toBeNull();
    expect(spent.prev).toEqual([0, 10000, 0, 0, 0, 0, 0].map((_, i) => (i === 1 ? 10000 : 0)));
  });
  it("Down and Same sentences", () => {
    const usage = (m: number) => data({ usage: [u("2026-12-15", "Code", m), u("2026-12-09", "Code", 300)] });
    expect(weekNumbers(usage(270), MON, TODAY)[0].sentence).toBe("Down 10% on last week.");
    expect(weekNumbers(usage(300), MON, TODAY)[0].sentence).toBe("Same as last week.");
  });
  it("singular copy", () => {
    const one = data({ counts: [{ day: "2026-12-15", captures: 1, notes: 1 }], entries: [e(1, "2026-12-15", "Tea", 500)], budgetCents: null });
    const n = weekNumbers(one, MON, TODAY);
    expect(n[1].sentence).toBe("1 note edited");
    expect(n[3].sentence).toBe("1 purchase");
  });
});

describe("focusTargets", () => {
  it("falls back when Coding has no targets", () => {
    expect(focusTargets([{ ...coding, targets: [] }])).toEqual(["big-app · Code", "big-app · Terminal"]);
  });
  it("uses the Coding habit, else the fallback when archived", () => {
    expect(focusTargets([coding])).toEqual(["Code"]);
    expect(focusTargets([{ ...coding, archived: true }])).toEqual(["big-app · Code", "big-app · Terminal"]);
  });
});

describe("heatmap and spending", () => {
  it("flags caution, caps at 4, sorts", () => {
    const rows = heatmap(data(), MON);
    expect(rows.length).toBe(4);
    expect(rows[0].name).toBe("Code");
    expect(rows.find((r) => r.name === "youtube.com")!.caution).toBe(true);
    expect(rows.find((r) => r.name === "Code")!.caution).toBe(false);
    expect(rows.map((r) => r.total)).toEqual([...rows.map((r) => r.total)].sort((a, b) => b - a));
  });
  it("top spending", () => {
    expect(topSpending(data(), MON)[0]).toEqual({ item: "Shoes", cents: 15000 });
  });
});
