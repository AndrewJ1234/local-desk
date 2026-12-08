import { useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import * as api from "../lib/api";
import { CaptureInput } from "./CaptureInput";
import { openPane } from "../shell/panes";
import { shell } from "../shell/actions";
import { HabitChips, HabitsGlance, useHabitsToday } from "./HabitsTodayCard";
import { WeatherCard } from "./WeatherCard";
import { StocksCard } from "./StocksCard";
import { NewsCard } from "./NewsCard";
import { RemindersCard, ScheduleCard, useCalendarDay } from "./CalendarCard";
import { Card } from "./Card";
import { dayTimeline } from "./cards";
import { onThisDay } from "../notes/daily";
import { SceneBackdrop } from "../theme/SceneBackdrop";

/** Today: a glance strip (weather, habits, stocks), the capture field, then your day (left) and the news (right). */
export function Today() {
  const [captures, setCaptures] = useState<api.Capture[]>([]);
  const [notes, setNotes] = useState<api.NoteMeta[]>([]);
  const [now, setNow] = useState(() => new Date());
  const habits = useHabitsToday();
  const calendar = useCalendarDay();

  const refresh = async () => {
    const [c, n] = await Promise.all([api.todayCaptures(), api.listNotes()]);
    setCaptures(c);
    setNotes(n);
  };

  useEffect(() => {
    void refresh();
    const tick = window.setInterval(() => setNow(new Date()), 60_000);
    const offs: Array<() => void> = [];
    let disposed = false;
    const add = (u: () => void) => (disposed ? u() : offs.push(u));
    void listen("daily://changed", () => void refresh()).then(add);
    void listen("fs://changed", () => void refresh()).then(add);
    return () => {
      disposed = true;
      window.clearInterval(tick);
      offs.forEach((f) => f());
    };
  }, []);

  const day = dayTimeline(captures, notes, now);
  const noteCount = day.length - captures.length;
  const past = onThisDay(notes.map((n) => n.path), now);

  const openCapture = async (c: api.Capture) => {
    const path = await api.todayPath();
    shell.switchWorkspace("notes");
    openPane("notes", { kind: "editor", path, line: c.line });
  };

  const openToday = async () => {
    const path = await api.todayPath();
    shell.switchWorkspace("notes");
    openPane("notes", { kind: "editor", path });
  };

  const openNote = (n: { path: string }) => {
    shell.switchWorkspace("notes");
    openPane("notes", { kind: "editor", path: n.path });
  };

  const date = now.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" });
  const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

  return (
    <div className="today">
      <SceneBackdrop />
      <div className="today-page">
        <header className="today-header">
          <h1>
            <button className="today-title" onClick={() => void openToday()} title="Open today's page">
              {date}
            </button>
          </h1>
        </header>

        <div className="glance">
          <WeatherCard />
          <HabitsGlance data={habits} />
          <StocksCard />
        </div>

        <CaptureInput onSaved={refresh} autoFocus voice />

        <div className="today-zones">
          <div className="today-col">
            <ScheduleCard {...calendar} />
            <HabitChips data={habits} />
            <Card title="Your day" meta={day.length ? `${plural(captures.length, "capture")} · ${plural(noteCount, "note")}` : undefined} className="today-day">
              {day.length ? (
                day.map((r) =>
                  r.kind === "capture" ? (
                    <li key={`c-${r.c.line}`} className="card-pick capture" onClick={() => void openCapture(r.c)}>
                      <span className="day-time">{r.time}</span>
                      <span className="day-kind" role="img" aria-label="Capture" />
                      <span className="card-grow capture-text">{r.c.text}</span>
                    </li>
                  ) : (
                    <li key={r.n.path} className="card-pick" onClick={() => openNote(r.n)}>
                      <span className="day-time">{r.time}</span>
                      <span className="day-kind note" role="img" aria-label="Note" />
                      <span className="card-grow card-ellipsis">{r.n.rel}</span>
                    </li>
                  ),
                )
              ) : (
                <li className="card-faint">Nothing yet today. ⌘⇧N captures a thought.</li>
              )}
            </Card>
            {past.length > 0 && (
              <Card title="On this day">
                {past.map((r) => (
                  <li key={r.path} className="card-pick" onClick={() => openNote(r)}>
                    <span className="card-grow card-ellipsis">{notes.find((n) => n.path === r.path)?.rel ?? r.path}</span>
                    <span className="card-faint">{r.label}</span>
                  </li>
                ))}
              </Card>
            )}
          </div>
          <div className="today-col">
            <RemindersCard {...calendar} />
            <NewsCard />
          </div>
        </div>
      </div>
    </div>
  );
}
