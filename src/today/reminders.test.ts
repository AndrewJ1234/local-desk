import { describe, expect, it } from "vitest";
import { dueLabel, remindersLeft } from "./CalendarCard";
import type { CalReminder } from "../lib/api";

const now = new Date(2026, 11, 7, 10, 0);
const r = (due: Date | null, time: boolean): CalReminder => ({
  id: "1", title: "t", due_ms: due ? due.getTime() : null, due_has_time: time, completed: false, list_id: "", list: "", notes: "",
});

describe("dueLabel", () => {
  it("shows later today as a time, not late", () => {
    expect(dueLabel(r(new Date(2026, 11, 7, 18, 0), true), now)).toEqual({ text: "6 pm", late: false });
  });
  it("yesterday without a time is late", () => {
    expect(dueLabel(r(new Date(2026, 11, 6), false), now)).toEqual({ text: "yesterday", late: true });
  });
  it("earlier today is late", () => {
    expect(dueLabel(r(new Date(2026, 11, 7, 9, 0), true), now)).toEqual({ text: "9 am", late: true });
  });
  it("older days show the date", () => {
    expect(dueLabel(r(new Date(2026, 11, 4), false), now)).toEqual({ text: "Dec 4", late: true });
  });
  it("no due date is empty", () => {
    expect(dueLabel(r(null, false), now)).toEqual({ text: "", late: false });
  });
});

describe("remindersLeft", () => {
  it("ignores done ids that are no longer listed", () => {
    const list = [r(null, false), { ...r(null, false), id: "2" }];
    expect(remindersLeft(list, new Set(["1", "gone"]))).toBe(1);
  });
});
