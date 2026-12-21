import { useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import * as api from "../lib/api";
import { CaptureInput } from "./CaptureInput";
import { openPane } from "../shell/panes";
import { shell } from "../shell/actions";
import { HabitChips, useHabitsToday } from "./HabitsTodayCard";
import { WeekStrip } from "./WeekStrip";
import { SetupLine, useSetupMissing } from "./SetupLine";
import { NewsCard } from "./NewsCard";
import { RemindersCard, ScheduleCard, calendarView, useCalendarDay } from "./CalendarCard";
import { Card } from "./Card";
import { onThisDay } from "../notes/daily";
import { SceneBackdrop } from "../theme/SceneBackdrop";
import { on } from "../lib/events";
import { Review } from "../review/Review";
import { takeReviewPending } from "../review/open";

/** Today: a daily page. Main column: date, week strip, setup line, capture, schedule. Side column: schedule, habits, on this day, reminders, news. */
export function Today() {
  const [notes, setNotes] = useState<api.NoteMeta[]>([]);
  const [now, setNow] = useState(() => new Date());
  const habits = useHabitsToday();
  const calendar = useCalendarDay();
  const [review, setReview] = useState(takeReviewPending);
  // Bumped on every open, so Review remounts on the current week even if it was left on a past one.
  const [opens, setOpens] = useState(0);
  const openReview = () => {
    setOpens((n) => n + 1);
    setReview(true);
  };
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
  useEffect(
    () =>
      on("review-open", () => {
        takeReviewPending();
        openReview();
      }),
    [],
  );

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

  // Review brings its own .today scroller; swapping the whole page avoids nesting two.
  if (review) return <Review key={opens} onClose={() => setReview(false)} />;

  return (
    <div className="today">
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
              <button className="card-link today-week-link" onClick={openReview}>
                This week
              </button>
            </header>
            <WeekStrip />
            <SetupLine
              missing={missing}
              onConnect={() => void api.calendarRequestAccess().then(calendar.reload, () => {})}
            />
            <CaptureInput onSaved={refresh} autoFocus voice />
            <ScheduleCard {...calendar} />
          </div>
          <aside className="today-side">
            <HabitChips data={habits} />
            <RemindersCard {...calendar} />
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
