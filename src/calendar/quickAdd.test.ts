import { describe as suite, expect, it } from "vitest";
import { describe, parseQuickAdd } from "./quickAdd";

const now = new Date(2026, 11, 7, 10, 0); // Mon Dec 7 2026, 10:00 local

const ev = (t: string) => {
  const q = parseQuickAdd(t, now);
  if (q.kind !== "event") throw new Error(`not event: ${JSON.stringify(q)}`);
  return q;
};
const rem = (t: string) => {
  const q = parseQuickAdd(t, now);
  if (q.kind !== "reminder") throw new Error(`not reminder: ${JSON.stringify(q)}`);
  return q;
};

suite("parseQuickAdd", () => {
  it("event with weekday and time", () => {
    const q = ev("lunch w/ Sam fri 1pm");
    expect(q.title).toBe("lunch w/ Sam");
    expect(q.start).toEqual(new Date(2026, 11, 11, 13, 0));
    expect(q.end).toEqual(new Date(2026, 11, 11, 14, 0));
  });
  it("past time today stays today", () => {
    expect(ev("standup 9:30am").start).toEqual(new Date(2026, 11, 7, 9, 30));
  });
  it("weekday today with passed time rolls to next week", () => {
    expect(ev("gym mon 7am").start).toEqual(new Date(2026, 11, 14, 7, 0));
  });
  it("weekday today with future time stays today", () => {
    expect(ev("call bo mon 6pm").start).toEqual(new Date(2026, 11, 7, 18, 0));
  });
  it("time range with tomorrow", () => {
    const q = ev("meeting 1-2pm tomorrow");
    expect(q.title).toBe("meeting");
    expect(q.start).toEqual(new Date(2026, 11, 8, 13, 0));
    expect(q.end).toEqual(new Date(2026, 11, 8, 14, 0));
  });
  it("noon and 24h", () => {
    const n = ev("lunch noon");
    expect(n.start).toEqual(new Date(2026, 11, 7, 12, 0));
    expect(n.end).toEqual(new Date(2026, 11, 7, 13, 0));
    expect(ev("review 18:00").start).toEqual(new Date(2026, 11, 7, 18, 0));
  });
  it("range with shared meridiem crossing noon", () => {
    const a = ev("work 9-5pm");
    expect([a.start, a.end]).toEqual([new Date(2026, 11, 7, 9), new Date(2026, 11, 7, 17)]);
    const b = ev("lunch 11-1pm");
    expect([b.start, b.end]).toEqual([new Date(2026, 11, 7, 11), new Date(2026, 11, 7, 13)]);
  });
  it("words that merely start with a month are not dates", () => {
    const q = rem("market 5");
    expect(q.title).toBe("market 5");
    expect(q.due).toBeNull();
    expect(rem("novel 3").due).toBeNull();
  });
  it("impossible dates stay in the title", () => {
    for (const t of ["feb 30", "2/31"]) {
      const q = rem(t);
      expect(q.title).toBe(t);
      expect(q.due).toBeNull();
    }
  });
  it("out-of-range am/pm times are not times", () => {
    expect(rem("call 13pm").due).toBeNull();
    expect(rem("call 1:99pm").due).toBeNull();
  });
  it("numeric date", () => {
    expect(ev("dentist 12/9 4pm").start).toEqual(new Date(2026, 11, 9, 16, 0));
  });
  it("remind me prefix", () => {
    const q = rem("remind me call mom fri 6pm");
    expect(q.title).toBe("call mom");
    expect(q.due).toEqual(new Date(2026, 11, 11, 18, 0));
    expect(q.dueHasTime).toBe(true);
  });
  it("todo without date", () => {
    const q = rem("todo buy milk");
    expect(q.title).toBe("buy milk");
    expect(q.due).toBeNull();
  });
  it("date without time is a reminder", () => {
    const q = rem("dinner fri");
    expect(q.due).toEqual(new Date(2026, 11, 11));
    expect(q.dueHasTime).toBe(false);
  });
  it("bare number is not a time", () => {
    const q = rem("call mom 5");
    expect(q.title).toBe("call mom 5");
    expect(q.due).toBeNull();
  });
  it("past month/day rolls to next year", () => {
    expect(rem("party dec 3").due).toEqual(new Date(2027, 11, 3));
  });
  it("errors without a title", () => {
    expect(parseQuickAdd("6pm", now)).toEqual({ kind: "error", message: "Add a title" });
    expect(parseQuickAdd("   ", now).kind).toBe("error");
  });
});

suite("describe", () => {
  it("event preview", () => {
    expect(describe(parseQuickAdd("lunch w/ Sam fri 1pm", now), now)).toBe(
      "Event · Fri Dec 11 · 1:00–2:00 pm",
    );
  });
  it("reminder without date", () => {
    expect(describe(parseQuickAdd("todo buy milk", now), now)).toBe("Reminder · no date");
  });
});
