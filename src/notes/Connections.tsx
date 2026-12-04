import { useEffect, useState } from "react";
import * as api from "../lib/api";
import { connectionRows, type Row } from "./connectionsRows";

const KEY = "connections:collapsed";

function day(ms: number): string {
  return new Date(ms).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

/** Backlinks and similar thoughts under an open note. Hidden for files outside the notes folder. */
export function Connections(props: { path: string; onOpen(hit: api.Hit): void; onShowMap?(): void }) {
  const [rows, setRows] = useState<Row[]>([]);
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(KEY) === "1");

  useEffect(() => {
    let live = true;
    const load = () =>
      api
        .noteConnections(props.path)
        .then((c) => live && setRows(connectionRows(c)))
        .catch(() => live && setRows([]));
    void load();
    const off = api.onIndexChanged(() => void load());
    return () => {
      live = false;
      void off.then((f) => f());
    };
  }, [props.path]);

  if (rows.length === 0) return null;
  const links = rows.filter((r) => r.group === "links").length;
  const toggle = () => {
    localStorage.setItem(KEY, collapsed ? "0" : "1");
    setCollapsed(!collapsed);
  };

  return (
    <section className="connections">
      <header className="connections-header">
        <button className="connections-toggle" aria-expanded={!collapsed} onClick={toggle}>
          <span className="connections-chevron">{collapsed ? "›" : "⌄"}</span>
          Links to this · {links}
          <span className="connections-sep">Similar thoughts · {rows.length - links}</span>
        </button>
        {props.onShowMap && <button onClick={props.onShowMap}>Show on map</button>}
      </header>
      {!collapsed && (
        <ul className="connections-list">
          {rows.map((r) => (
            <li key={`${r.group}:${r.hit.path}:${r.hit.line}`} onClick={() => props.onOpen(r.hit)}>
              <span className="connections-date">{r.dated && day(r.hit.date_ms)}</span>
              <span className="connections-text">{r.hit.title}</span>
              {r.reason && <span className="connections-reason">{r.reason}</span>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
