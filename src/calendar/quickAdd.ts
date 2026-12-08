export type QuickAdd =
  | { kind: "event"; title: string; start: Date; end: Date }
  | { kind: "reminder"; title: string; due: Date | null; dueHasTime: boolean }
  | { kind: "error"; message: "Add a title" };

const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const PREFIX = /^\s*(?:remind me|todo|task)\b/i;
const H12 = "(1[0-2]|0?[1-9])";
const MIN = "(?::([0-5]\\d))?";
const RANGE = new RegExp(`\\b${H12}${MIN}\\s*-\\s*${H12}${MIN}\\s*(am|pm)\\b`, "i");
const AMPM = new RegExp(`\\b${H12}${MIN}\\s*(am|pm)\\b`, "i");
const H24 = /\b([01]?\d|2[0-3]):([0-5]\d)\b/;
const NOON = /\bnoon\b/i;
const REL = /\b(today|tomorrow)\b/i;
const WEEKDAY = /\b(sun|mon|tue|tues|wed|thu|thur|thurs|fri|sat)(?:day|sday|nesday|rsday|urday)?\b/i;
const MONTH_DAY =
  /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?\s+(\d{1,2})\b/i;
const NUMERIC = /\b(\d{1,2})\/(\d{1,2})\b/;

const to24 = (h: number, ampm: string) => (h % 12) + (ampm.toLowerCase() === "pm" ? 12 : 0);

/** Remove the first match of `re` from `s`; returns the match (or null) and the rest. */
function take(s: string, re: RegExp): [RegExpMatchArray | null, string] {
  const m = s.match(re);
  return m ? [m, s.replace(re, " ")] : [null, s];
}

export function parseQuickAdd(text: string, now: Date): QuickAdd {
  const forced = PREFIX.test(text);
  let rest = text.replace(PREFIX, " ");

  let time: { h: number; m: number } | null = null;
  let endTime: { h: number; m: number } | null = null;
  let m: RegExpMatchArray | null;
  [m, rest] = take(rest, RANGE);
  if (m) {
    time = { h: to24(+m[1], m[5]), m: +(m[2] ?? 0) };
    endTime = { h: to24(+m[3], m[5]), m: +(m[4] ?? 0) };
    // The range shares one meridiem: "9-5pm" is 9am-5pm, not 9pm-5pm.
    const mins = (t: { h: number; m: number }) => t.h * 60 + t.m;
    if (mins(endTime) <= mins(time) && time.h >= 12) time.h -= 12;
    if (mins(endTime) <= mins(time)) endTime = { h: time.h + 1, m: time.m };
  } else {
    [m, rest] = take(rest, AMPM);
    if (m) time = { h: to24(+m[1], m[3]), m: +(m[2] ?? 0) };
    else {
      [m, rest] = take(rest, H24);
      if (m) time = { h: +m[1], m: +m[2] };
      else {
        [m, rest] = take(rest, NOON);
        if (m) time = { h: 12, m: 0 };
      }
    }
  }

  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const at = (d: Date, t: { h: number; m: number }) =>
    new Date(d.getFullYear(), d.getMonth(), d.getDate(), t.h, t.m);
  let date: Date | null = null;

  [m, rest] = take(rest, REL);
  if (m) {
    date = new Date(today);
    if (m[1].toLowerCase() === "tomorrow") date.setDate(date.getDate() + 1);
  } else {
    [m, rest] = take(rest, WEEKDAY);
    if (m) {
      const dow = DAYS.indexOf(m[1].toLowerCase().slice(0, 3));
      let diff = (dow - today.getDay() + 7) % 7;
      // Today only counts when the time is still ahead; no time means today.
      if (diff === 0 && time && at(today, time) <= now) diff = 7;
      date = new Date(today.getFullYear(), today.getMonth(), today.getDate() + diff);
    } else {
      // An impossible date ("feb 30") stays in the title instead of rolling over.
      for (const re of [MONTH_DAY, NUMERIC]) {
        m = rest.match(re);
        if (!m) continue;
        const mo = re === MONTH_DAY ? MONTHS.indexOf(m[1].toLowerCase().slice(0, 3)) : +m[1] - 1;
        const d = +m[2];
        let cand = new Date(today.getFullYear(), mo, d);
        if (cand < today) cand = new Date(today.getFullYear() + 1, mo, d);
        if (mo >= 0 && mo < 12 && cand.getMonth() === mo && cand.getDate() === d) {
          date = cand;
          rest = rest.replace(re, " ");
          break;
        }
      }
    }
  }

  const title = rest.replace(/\s+/g, " ").trim();
  if (!title) return { kind: "error", message: "Add a title" };

  if (time && !forced) {
    const start = at(date ?? today, time);
    const end = endTime ? at(date ?? today, endTime) : new Date(start.getTime() + 3600_000);
    return { kind: "event", title, start, end };
  }
  const base = date ?? (time ? today : null);
  return {
    kind: "reminder",
    title,
    due: base && time ? at(base, time) : base,
    dueHasTime: time !== null && base !== null,
  };
}

const day = (d: Date) => `${DAY_NAMES[d.getDay()]} ${MONTH_NAMES[d.getMonth()]} ${d.getDate()}`;
const clock = (d: Date) => `${d.getHours() % 12 || 12}:${String(d.getMinutes()).padStart(2, "0")}`;
const ampm = (d: Date) => (d.getHours() < 12 ? "am" : "pm");

/** One-line preview of what will be created. */
export function describe(q: QuickAdd, now: Date): string {
  if (q.kind === "error") return q.message;
  const withYear = (d: Date) => (d.getFullYear() === now.getFullYear() ? day(d) : `${day(d)} ${d.getFullYear()}`);
  if (q.kind === "event") {
    const span =
      ampm(q.start) === ampm(q.end)
        ? `${clock(q.start)}–${clock(q.end)} ${ampm(q.end)}`
        : `${clock(q.start)} ${ampm(q.start)}–${clock(q.end)} ${ampm(q.end)}`;
    return `Event · ${withYear(q.start)} · ${span}`;
  }
  if (!q.due) return "Reminder · no date";
  return `Reminder · ${withYear(q.due)}${q.dueHasTime ? ` · ${clock(q.due)} ${ampm(q.due)}` : ""}`;
}
