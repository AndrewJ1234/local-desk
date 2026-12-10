import { useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import * as api from "../lib/api";
import { CaptureInput } from "./CaptureInput";
import { openPane } from "../shell/panes";
import { shell } from "../shell/actions";
import { HabitChips, useHabitsToday } from "./HabitsTodayCard";
import { GlanceLine } from "./GlanceLine";
import { SetupLine, useSetupMissing } from "./SetupLine";
import { NewsCard } from "./NewsCard";
import { RemindersCard, ScheduleCard, calendarView, useCalendarDay } from "./CalendarCard";
import { Card } from "./Card";
import { onThisDay } from "../notes/daily";
import { SceneBackdrop } from "../theme/SceneBackdrop";

/** Today: a daily page. Main column: header, glance line, setup line, capture. Side column: schedule, habits, on this day, reminders, news. */
export function Today() {
  const [notes, setNotes] = useState<api.NoteMeta[]>([]);
  const [now, setNow] = useState(() => new Date());
  const habits = useHabitsToday();
  const calendar = useCalendarDay();
  const missing = useSetupMissing(habits.loaded && habits.rows.length === 0, calendarView(calendar.status) === "connect");

  const refresh = async () => {
    setNotes(await api.listNotes());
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

  const past = onThisDay(notes.map((n) => n.path), now);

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

  return (
    <div
      className="today"
      onKeyDown={(e) => {
        const t = e.target as HTMLElement;
        // Inputs elsewhere (calendar, weather sheet) already use Enter; only the capture field may open the page.
        if (e.defaultPrevented || (t.closest("input, textarea, [contenteditable]") && !t.closest(".capture-field"))) return;
        if (e.metaKey && e.key === "Enter") {
          e.preventDefault();
          void openToday();
        }
      }}
    >
      <SceneBackdrop />
      <div className="today-page">
        <div className="today-grid">
          <div className="today-main">
            <header className="today-header">
              <h1>
                <button className="today-title" onClick={() => void openToday()}>
                  {date}
                </button>
              </h1>
              <span className="today-hint">
                open page <kbd>⌘↵</kbd>
              </span>
            </header>
            <GlanceLine habits={habits} />
            <SetupLine
              missing={missing}
              onConnect={() => void api.calendarRequestAccess().then(calendar.reload, () => {})}
            />
            <CaptureInput onSaved={refresh} autoFocus voice />
            <section className="today-sec">
              <h2 className="today-label">Today so far</h2>
              <p className="today-feed-empty">Your day fills in as you work: thoughts, notes, spending, time.</p>
            </section>
          </div>
          <aside className="today-side">
            <ScheduleCard {...calendar} />
            <RemindersCard {...calendar} />
            <HabitChips data={habits} />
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
            <NewsCard />
          </aside>
        </div>
      </div>
    </div>
  );
}
