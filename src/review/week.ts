import { addDays, iso } from "../habits/stats";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export const mondayOf = (d: Date) => addDays(d, -((d.getDay() + 6) % 7));

export const weekDays = (monday: Date): string[] =>
  Array.from({ length: 7 }, (_, i) => iso(addDays(monday, i)));

/** ISO 8601 week label of a Monday, e.g. "2026-W51"; matches Rust `week_label`. */
export function isoWeek(monday: Date): string {
  const thu = addDays(monday, 3); // the Thursday decides the ISO week-year
  const dayOfYear = Math.round((thu.getTime() - new Date(thu.getFullYear(), 0, 1).getTime()) / 864e5);
  return `${thu.getFullYear()}-W${String(Math.floor(dayOfYear / 7) + 1).padStart(2, "0")}`;
}

export function weekTitle(monday: Date): string {
  const sun = addDays(monday, 6);
  const end = sun.getMonth() === monday.getMonth() ? `${sun.getDate()}` : `${MONTHS[sun.getMonth()]} ${sun.getDate()}`;
  return `Week of ${MONTHS[monday.getMonth()]} ${monday.getDate()} – ${end}`;
}

export function shiftWeek(monday: Date, n: number, today: Date): Date | null {
  const next = addDays(monday, 7 * n);
  return next > mondayOf(today) ? null : next;
}
