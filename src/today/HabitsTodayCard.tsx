import { useCallback, useEffect, useMemo, useState } from "react";
import * as api from "../lib/api";
import { on, emit } from "../lib/events";
import { iso, type Marks } from "../habits/stats";
import { Card, useRefresh } from "./Card";
import { habitsToday } from "./cards";

/** Today's marked habits, shared by the glance strip and the habit pills. */
export function useHabitsToday() {
  const [habits, setHabits] = useState<api.Habit[]>([]);
  const [marks, setMarks] = useState<Marks>(new Set());
  const [today, setToday] = useState(() => new Date());

  const load = useCallback(async () => {
    const now = new Date();
    try {
      const [hs, d] = await Promise.all([api.habitsList(), api.habitsData(iso(now), iso(now))]);
      setHabits(hs);
      setMarks(new Set(d.marks.map(([id, day]) => `${id}:${day}`)));
      setToday(now);
    } catch {
      // keep the last data
    }
  }, []);
  useRefresh(() => void load(), 60_000);
  useEffect(() => on("habits-changed", () => void load()), [load]);

  const { rows, done } = useMemo(() => habitsToday(habits, marks, today), [habits, marks, today]);

  const toggle = async (h: api.Habit, isDone: boolean) => {
    try {
      await api.habitMark(h.id, iso(today), !isDone);
      await load();
      emit("habits-changed");
    } catch {
      // the dot stays as it was
    }
  };

  return { rows, done, toggle };
}
type HabitsToday = ReturnType<typeof useHabitsToday>;

/** Glance strip cell: "2 of 4" and one bar segment per habit. */
export function HabitsGlance({ data: { rows, done } }: { data: HabitsToday }) {
  return (
    <Card className="glance-cell" title="Habits">
      {rows.length ? (
        <>
          <li className="glance-big">
            {done}
            <span className="glance-of"> of {rows.length}</span>
          </li>
          <li className="glance-meter" aria-hidden>
            {rows.map(({ h }, i) => (
              <i key={h.id} className={i < done ? "on" : undefined} />
            ))}
          </li>
        </>
      ) : (
        <li className="card-faint">No habits yet.</li>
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
