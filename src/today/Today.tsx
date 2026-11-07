import { useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import * as api from "../lib/api";
import { CaptureInput } from "./CaptureInput";
import { openPane } from "../shell/panes";
import { shell } from "../shell/actions";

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

  const openNote = (n: api.NoteMeta) => {
    shell.switchWorkspace("notes");
    openPane("notes", { kind: "editor", path: n.path });
  };

  return (
    <div className="today">
      <header className="today-header">
        <h1>
          {now.toLocaleDateString(undefined, {
            weekday: "long",
            month: "long",
            day: "numeric",
            year: "numeric",
          })}
        </h1>
      </header>
      <CaptureInput onSaved={refresh} autoFocus />
      <div className="today-cards">
        <section className="card">
          <h2>
            Captured today <span className="label-count">· {captures.length}</span>
          </h2>
          {captures.length === 0 ? (
            <p className="muted">Nothing captured yet. ⌘⇧N to start.</p>
          ) : (
            <ul className="capture-list">
              {captures.map((c, i) => (
                <li key={`${c.time}-${i}`} onClick={() => void openCapture(c)}>
                  <span className="capture-time">{c.time}</span>
                  <span className="capture-text">{c.text}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="card">
          <h2>
            Notes touched <span className="label-count">· {touched.length}</span>
          </h2>
          {touched.length === 0 ? (
            <p className="muted">No notes changed today.</p>
          ) : (
            <ul className="note-touch-list">
              {touched.map((n) => (
                <li key={n.path} onClick={() => openNote(n)}>
                  {n.rel}
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="card later">
          <h2>Journal</h2>
          <p className="muted">Voice journaling, calendar, and streaks — later.</p>
          <span className="later-badge">later</span>
        </section>
        <section className="card later">
          <h2>Budget</h2>
          <p className="muted">Budgets and spending — later.</p>
          <span className="later-badge">later</span>
        </section>
        <section className="card later">
          <h2>Where your time went</h2>
          <p className="muted">Activity log — later.</p>
          <span className="later-badge">later</span>
        </section>
      </div>
    </div>
  );
}
