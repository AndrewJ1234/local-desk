import { useCallback, useEffect, useMemo, useState } from "react";
import * as api from "../lib/api";
import { on, emit } from "../lib/events";
import { addDays, iso, type Marks } from "../habits/stats";
import { shell } from "../shell/actions";
import { Spark } from "./Spark";
import { Card, useRefresh } from "./Card";
import { habitsToday, habitsWeek } from "./cards";

/** Today's marked habits, shared by the glance strip and the habit pills. */
export function useHabitsToday() {
  const [habits, setHabits] = useState<api.Habit[]>([]);
  const [marks, setMarks] = useState<Marks>(new Set());
  const [today, setToday] = useState(() => new Date());
  const [loaded, setLoaded] = useState(false);

  const load = useCallback(async () => {
    const now = new Date();
    try {
      // ponytail: 60 days of marks, so a longer streak shows as 60; widen if that matters.
      const [hs, d] = await Promise.all([api.habitsList(), api.habitsData(iso(addDays(now, -59)), iso(now))]);
      setHabits(hs);
      setMarks(new Set(d.marks.map(([id, day]) => `${id}:${day}`)));
      setToday(now);
      setLoaded(true);
    } catch {
      // keep the last data
    }
  }, []);
  useRefresh(() => void load(), 60_000);
  useEffect(() => on("habits-changed", () => void load()), [load]);

  const { rows, done } = useMemo(() => habitsToday(habits, marks, today), [habits, marks, today]);
  const week = useMemo(() => habitsWeek(habits, marks, today), [habits, marks, today]);

  const toggle = async (h: api.Habit, isDone: boolean) => {
    try {
      await api.habitMark(h.id, iso(today), !isDone);
      await load();
      emit("habits-changed");
    } catch {
      // the dot stays as it was
    }
  };

  return { rows, done, week, toggle, loaded };
}
type HabitsToday = ReturnType<typeof useHabitsToday>;

/** Glance strip cell: "2 of 4 today", the current streak, and a 7-day line. */
export function HabitsGlance({ data: { rows, done, week } }: { data: HabitsToday }) {
  return (
    <Card className="glance-cell" title="Habits" meta={rows.length ? "7 days" : undefined}>
      {rows.length ? (
        <>
          <li className="glance-big">
            {done}
            <small>of {rows.length} today</small>
          </li>
          <li className="glance-line">{week.streak ? `Streak ${week.streak} day${week.streak === 1 ? "" : "s"}` : "No streak yet"}</li>
          <Spark values={week.days} accent />
        </>
      ) : (
        <>
          <li className="glance-big card-faint">—</li>
          <li className="glance-line">No habits yet</li>
          <li className="glance-line">
            <button className="card-link glance-add" onClick={() => shell.switchWorkspace("habits")}>
              Add in Habits
            </button>{" "}
            <kbd>⌘5</kbd>
          </li>
        </>
      )}
    </Card>
  );
}

/** One pill per habit; a click marks or unmarks it for today. */
export function HabitChips({ data: { rows, toggle } }: { data: HabitsToday }) {
  return (
    <section className="today-sec">
      <h2 className="today-label">Habits today</h2>
      {rows.length ? (
        <div className="habit-chips">
          {rows.map(({ h, done: isDone }) => (
            <button
              key={h.id}
              className={isDone ? "habit-chip on" : "habit-chip"}
              aria-label={`${h.name}, ${isDone ? "done" : "not done"} today`}
              aria-pressed={isDone}
              onClick={() => void toggle(h, isDone)}
            >
              <i />
              {h.name}
              {h.rhythm === "weekly" && <small>weekly</small>}
            </button>
          ))}
        </div>
      ) : (
        <p className="card-faint">No habits yet. Add them in Habits.</p>
      )}
    </section>
  );
}
