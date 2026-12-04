import { useEffect, useState } from "react";
import type { IDockviewPanelProps } from "dockview-react";
import * as api from "../lib/api";
import { openPane, workspaceOf } from "../shell/panes";
import { monthCounts } from "./timeline";

const monthName = (m: string) =>
  new Date(Number(m.slice(0, 4)), Number(m.slice(5)) - 1).toLocaleDateString(undefined, { month: "short", year: "numeric" });
const day = (ms: number) => new Date(ms).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });

/** Every thought about one `#tag` or `[[note]]`, newest first, with thoughts per month on top. */
export function TimelinePane(props: IDockviewPanelProps<{ kind: "timeline"; subject: string }>) {
  const subject = props.params.subject;
  const [hits, setHits] = useState<api.Hit[] | null>(null);

  useEffect(() => {
    let live = true;
    const load = () =>
      api
        .subjectTimeline(subject)
        .then((h) => live && setHits(h))
        .catch(() => live && setHits([]));
    void load();
    const off = api.onIndexChanged(() => void load());
    return () => {
      live = false;
      void off.then((f) => f());
    };
  }, [subject]);

  if (hits === null) return <div className="timeline" />;
  const months = monthCounts(hits);
  const max = Math.max(1, ...months.map((m) => m.count));
  const open = (h: api.Hit) =>
    openPane(workspaceOf(props.api.id) ?? "notes", { kind: "editor", path: h.path, line: h.line });

  return (
    <div className="timeline">
      <header className="timeline-header">
        <h1>{subject}</h1>
        <p>
          {hits.length === 0
            ? "No thoughts about this yet."
            : `${hits.length} thought${hits.length === 1 ? "" : "s"} since ${monthName(months[0].month)}`}
        </p>
      </header>
      {months.length > 1 && (
        <div className="timeline-bars" role="img" aria-label="Thoughts per month">
          {months.map((m) => (
            <div key={m.month} className="timeline-bar" title={`${monthName(m.month)}: ${m.count}`}>
              <div className={m.count ? "fill" : "fill empty"} style={{ height: `${Math.max(6, (m.count / max) * 100)}%` }} />
            </div>
          ))}
        </div>
      )}
      <ul className="timeline-list">
        {hits.map((h) => (
          <li key={`${h.path}:${h.line}`} onClick={() => open(h)}>
            <span className="timeline-date">{day(h.date_ms)}</span>
            <span className="timeline-text">{h.excerpt || h.title}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
