import { describe, expect, it } from "vitest";
import type * as api from "../lib/api";
import { dayFeed } from "./feed";

const midnight = new Date(2026, 11, 9).getTime();
const base = { captures: [], entries: [], notes: [], usage: [], today: "2026-12-09", midnightMs: midnight, dailyPath: "/n/daily/2026-12-09.md" };
const usage = (domain: string, seconds: number, app = "Safari") => ({ day: "2026-12-09", app, domain, seconds }) as api.UsageRow;
const note = (path: string, modified_ms: number) => ({ path, rel: "", modified_ms }) as api.NoteMeta;
const entry = (day: string, time: string, item: string, account: string, cents: number) =>
  ({ id: 1, day, time, item, account, cents }) as api.MoneyEntry;

describe("dayFeed", () => {
  it("is empty when everything is empty", () => {
    expect(dayFeed(base)).toEqual([]);
  });
  it("maps captures to Thought", () => {
    expect(dayFeed({ ...base, captures: [{ time: "09:12", text: "idea", line: 4 }] })).toEqual([
      { kind: "Thought", time: "09:12", text: "idea", line: 4 },
    ]);
  });
  it("maps today's spending and drops other days", () => {
    const rows = dayFeed({
      ...base,
      entries: [entry("2026-12-09", "12:30", "Lunch", "Card", 1450), entry("2026-12-08", "10:00", "Old", "Card", 1)],
    });
    expect(rows).toEqual([{ kind: "Spent", time: "12:30", text: "Lunch · Card", cents: 1450 }]);
  });
  it("leaves out an empty account", () => {
    const rows = dayFeed({ ...base, entries: [entry("2026-12-09", "08:00", "Coffee", "", 450)] });
    expect(rows).toEqual([{ kind: "Spent", time: "08:00", text: "Coffee", cents: 450 }]);
  });
  it("maps notes edited today, dropping old and the daily note", () => {
    const t = new Date(2026, 11, 9, 14, 5).getTime();
    const rows = dayFeed({
      ...base,
      notes: [note("/n/ideas.md", t), note("/n/old.md", midnight - 1), note(base.dailyPath, t)],
    });
    expect(rows).toEqual([{ kind: "Note", time: "14:05", text: "ideas", path: "/n/ideas.md" }]);
  });
  it("sorts newest first, ties keep input order", () => {
    const rows = dayFeed({
      ...base,
      captures: [
        { time: "09:00", text: "a", line: 1 },
        { time: "11:00", text: "b", line: 2 },
        { time: "09:00", text: "c", line: 3 },
      ],
    });
    expect(rows.map((r) => (r as { text: string }).text)).toEqual(["b", "a", "c"]);
  });
  it("adds one last Time row: top 3, summed, >= 1 min", () => {
    const rows = dayFeed({
      ...base,
      captures: [{ time: "09:00", text: "a", line: 1 }],
      usage: [
        usage("big-app", 3000),
        usage("big-app", 2700, "Code"),
        usage("github.com", 2460),
        usage("", 1200, "Xcode"),
        usage("x.com", 600),
        usage("a.com", 30),
      ],
    });
    expect(rows[rows.length - 1]).toEqual({ kind: "Time", text: "big-app 1 h 35 · github.com 41 min · Xcode 20 min" });
    expect(rows).toHaveLength(2);
  });
  it("formats whole hours without minutes", () => {
    expect(dayFeed({ ...base, usage: [usage("a.com", 7200)] })).toEqual([{ kind: "Time", text: "a.com 2 h" }]);
  });
  it("no Time row when usage is under a minute", () => {
    expect(dayFeed({ ...base, usage: [usage("a.com", 30)] })).toEqual([]);
  });
});
