import { useEffect, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import * as api from "../lib/api";
import { dayFeed, type FeedRow } from "./feed";
import { iso } from "../habits/stats";
import { formatCents } from "../money/parse";
import { openPane } from "../shell/panes";
import { shell } from "../shell/actions";

const MAX = 20;

/** "Today so far": captures, spending, edited notes and top time, newest first. */
export function TodayFeed({ notes }: { notes: api.NoteMeta[] }) {
  const [rows, setRows] = useState<FeedRow[]>([]);
  const [dailyPath, setDailyPath] = useState("");
  const [links, setLinks] = useState<Record<string, number>>({});
  const [all, setAll] = useState(false);
  const notesRef = useRef(notes);
  notesRef.current = notes;

  // Only the newest load may write; on error keep the last rows.
  const seq = useRef(0);
  const load = () => {
    const n = ++seq.current;
    const now = new Date();
    const today = iso(now);
    const midnightMs = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    return Promise.all([
      api.todayCaptures(),
      api.moneyData(today, today),
      api.habitsData(today, today),
      api.todayPath(),
    ]).then(
      ([captures, money, habits, path]) => {
        if (n !== seq.current) return;
        setDailyPath(path);
        setRows(
          dayFeed({ captures, entries: money.entries, notes: notesRef.current, usage: habits.usage, today, midnightMs, dailyPath: path }),
        );
      },
      () => {},
    );
  };

  useEffect(() => {
    void load();
  }, [notes]);

  useEffect(() => {
    const refresh = () => void load();
    window.addEventListener("focus", refresh);
    const offs: Array<() => void> = [];
    let disposed = false;
    const add = (u: () => void) => (disposed ? u() : offs.push(u));
    void listen("daily://changed", refresh).then(add);
    void listen("fs://changed", refresh).then(add);
    return () => {
      disposed = true;
      window.removeEventListener("focus", refresh);
      offs.forEach((f) => f());
    };
  }, []);

  const shown = all ? rows : rows.slice(0, MAX);

  // Link counts for visible Note rows only (at most 20 calls).
  const notePaths = shown.flatMap((r) => (r.kind === "Note" ? [r.path] : [])).slice(0, MAX).join("\n");
  useEffect(() => {
    let live = true;
    const paths = notePaths ? notePaths.split("\n") : [];
    void Promise.all(
      paths.map((p) => api.noteConnections(p).then((c) => [p, c.links_in.length] as const, () => [p, 0] as const)),
    ).then((x) => live && setLinks(Object.fromEntries(x)));
    return () => {
      live = false;
    };
  }, [notePaths]);

  if (rows.length === 0) {
    return <p className="today-feed-empty">Your day fills in as you work: thoughts, notes, spending, time.</p>;
  }

  const open = (r: FeedRow) => {
    if (r.kind === "Thought") {
      shell.switchWorkspace("notes");
      openPane("notes", { kind: "editor", path: dailyPath, line: r.line });
    } else if (r.kind === "Note") {
      shell.switchWorkspace("notes");
      openPane("notes", { kind: "editor", path: r.path });
    } else shell.switchWorkspace(r.kind === "Spent" ? "finance" : "habits");
  };
  const right = (r: FeedRow) => {
    if (r.kind === "Spent") return formatCents(r.cents);
    if (r.kind !== "Note") return "";
    const n = links[r.path] ?? 0;
    return n ? `${n} ${n === 1 ? "link" : "links"}` : "";
  };

  return (
    <div className="today-feed">
      {shown.map((r, i) => (
        <button key={i} className="today-feed-row" onClick={() => open(r)}>
          <span className="today-feed-time">{r.kind === "Time" ? "" : r.time}</span>
          <span className="today-feed-kind">{r.kind}</span>
          <span className="today-feed-text">{r.text}</span>
          <span className="today-feed-right">{right(r)}</span>
        </button>
      ))}
      {!all && rows.length > MAX && (
        <button className="card-link today-feed-more" onClick={() => setAll(true)}>
          {rows.length - MAX} more
        </button>
      )}
    </div>
  );
}
