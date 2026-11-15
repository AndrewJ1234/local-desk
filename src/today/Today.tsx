import { useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import * as api from "../lib/api";
import { CaptureInput } from "./CaptureInput";
import { openPane } from "../shell/panes";
import { shell } from "../shell/actions";
import { Icon } from "../shell/Icon";
import { HabitsTodayCard } from "./HabitsTodayCard";
import { WeatherCard } from "./WeatherCard";
import { StocksCard } from "./StocksCard";
import { NewsCard } from "./NewsCard";
import { loadTodayView, saveTodayView, type TodayView } from "../shell/layoutStore";

const LATER = [
  { name: "Investing", short: "Investing", icon: "budget", when: "Step 5, part 2" },
] as const;

function sameDay(ms: number, ref: Date): boolean {
  const d = new Date(ms);
  return (
    d.getFullYear() === ref.getFullYear() &&
    d.getMonth() === ref.getMonth() &&
    d.getDate() === ref.getDate()
  );
}

export function Today() {
  const [captures, setCaptures] = useState<api.Capture[]>([]);
  const [notes, setNotes] = useState<api.NoteMeta[]>([]);
  const [now, setNow] = useState(() => new Date());
  const [view, setView] = useState<TodayView>(loadTodayView);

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

  const touched = notes
    .filter((n) => sameDay(n.modified_ms, now))
    .sort((a, b) => b.modified_ms - a.modified_ms);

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

  const openNote = (n: api.NoteMeta) => {
    shell.switchWorkspace("notes");
    openPane("notes", { kind: "editor", path: n.path });
  };

  const weekday = now.toLocaleDateString(undefined, { weekday: "long" });
  const monthDay = now.toLocaleDateString(undefined, { month: "long", day: "numeric" });
  const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

  const captureRows = captures.map((c, i) => (
    <li key={`${c.time}-${i}`} onClick={() => void openCapture(c)}>
      <span className="capture-time">{c.time}</span>
      <span className="capture-text">{c.text}</span>
    </li>
  ));
  const noteRows = touched.map((n) => (
    <li key={n.path} onClick={() => openNote(n)}>
      {n.rel}
    </li>
  ));

  const switcher = (
    <div className="segmented" role="group" aria-label="Today view">
      {(["compact", "list"] as const).map((v) => (
        <button
          key={v}
          aria-label={v === "compact" ? "Compact view" : "List view"}
          title={v === "compact" ? "Compact view" : "List view"}
          aria-pressed={view === v}
          onClick={() => {
            setView(v);
            saveTodayView(v);
          }}
        >
          <Icon name={v === "compact" ? "grid" : "list"} size={14} />
        </button>
      ))}
    </div>
  );

  if (view === "list") {
    return (
      <div className="today today-list">
        <div className="today-column">
          <header className="today-header">
            <div>
              <div className="today-weekday">{weekday}</div>
              <h1>
                <button className="today-title" onClick={() => void openToday()} title="Open today's page">
                  {monthDay}
                </button>
              </h1>
            </div>
            {switcher}
          </header>
          <CaptureInput onSaved={refresh} autoFocus voice />

          <HabitsTodayCard variant="group" />

          <h2 className="group-title">
            Captured today <span className="label-count">· {captures.length}</span>
          </h2>
          <ul className="group capture-list">
            {captures.length ? captureRows : <li className="group-empty">Nothing captured yet. ⌘⇧N to start.</li>}
          </ul>

          <h2 className="group-title">
            Notes touched <span className="label-count">· {touched.length}</span>
          </h2>
          <ul className="group note-touch-list">
            {touched.length ? noteRows : <li className="group-empty">No notes changed today.</li>}
          </ul>

          <WeatherCard variant="group" />
          <StocksCard variant="group" />
          <NewsCard variant="group" />

          <h2 className="group-title">Coming later</h2>
          <ul className="group later-list">
            {LATER.map((l) => (
              <li key={l.name}>
                <span className="later-icon">
                  <Icon name={l.icon} size={13} />
                </span>
                {l.name}
                <span className="later-when">{l.when}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    );
  }

  return (
    <div className="today today-compact">
      <header className="today-header">
        <h1>
          <button className="today-title" onClick={() => void openToday()} title="Open today's page">
            {weekday}, {monthDay}
          </button>
          <span className="today-counts">
            {plural(captures.length, "capture")} · {plural(touched.length, "note")}
          </span>
        </h1>
        {switcher}
      </header>
      <div className="today-panels">
        <div className="today-col">
          <CaptureInput onSaved={refresh} autoFocus voice />
          <HabitsTodayCard variant="panel" />
          <section className="panel">
            <h2>Captured today</h2>
            {captures.length ? (
              <ul className="capture-list">{captureRows}</ul>
            ) : (
              <p className="muted">Nothing captured yet. ⌘⇧N to start.</p>
            )}
          </section>
          <section className="panel">
            <h2>Notes touched</h2>
            {touched.length ? (
              <ul className="note-touch-list">{noteRows}</ul>
            ) : (
              <p className="muted">No notes changed today.</p>
            )}
          </section>
        </div>
        <div className="today-col">
          <WeatherCard variant="panel" />
          <StocksCard variant="panel" />
          <NewsCard variant="panel" />
        </div>
      </div>
      <div className="later-row">
        <span className="later-label">Later</span>
        {LATER.map((l) => (
          <span key={l.name} className="later-pill" title={`${l.name}: ${l.when}`}>
            <Icon name={l.icon} size={12} />
            {l.short}
          </span>
        ))}
      </div>
    </div>
  );
}
