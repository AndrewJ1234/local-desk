import { useCallback, useEffect, useMemo, useState } from "react";
import * as api from "../lib/api";
import { on, emit } from "../lib/events";
import { iso, type Marks } from "../habits/stats";
import { Card, useRefresh, type CardVariant } from "./Card";
import { habitsToday } from "./cards";

export function HabitsTodayCard({ variant }: { variant: CardVariant }) {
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

  return (
    <Card variant={variant} title="Habits today" meta={rows.length ? `${done} of ${rows.length}` : undefined}>
      {rows.length ? (
        rows.map(({ h, done: isDone }) => (
          <li key={h.id}>
            <button
              className={isDone ? "card-dot on" : "card-dot"}
              aria-label={`${h.name}, ${isDone ? "done" : "not done"} today`}
              aria-pressed={isDone}
              onClick={() => void toggle(h, isDone)}
            />
            <span className="card-grow card-ellipsis">{h.name}</span>
            {h.rhythm === "weekly" && <span className="card-src">weekly</span>}
          </li>
        ))
      ) : (
        <li className="card-faint">No habits yet. Add them in Habits.</li>
      )}
    </Card>
  );
}
