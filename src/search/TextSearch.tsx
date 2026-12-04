import { useEffect, useState } from "react";
import { Command } from "cmdk";
import * as api from "../lib/api";
import { dateRange, type DateChoice } from "../notes/dateRange";

const CHOICES: { id: Exclude<DateChoice, object>; label: string }[] = [
  { id: "any", label: "Any time" },
  { id: "today", label: "Today" },
  { id: "week", label: "This week" },
  { id: "month", label: "This month" },
  { id: "3months", label: "Last 3 months" },
];

/** The index marks matches with \u0001…\u0002; show them as <mark>. */
function Excerpt({ text }: { text: string }) {
  return (
    <>
      {text.split(/(\u0001[^\u0002]*\u0002)/).map((part, i) =>
        part.startsWith("\u0001") ? <mark key={i}>{part.slice(1, -1)}</mark> : part,
      )}
    </>
  );
}

const when = (ms: number) => new Date(ms).toLocaleDateString(undefined, { month: "short", day: "numeric" });

/** Full-text search over notes and captures, with a date filter; `#tag` and `[[Name]]` filter by subject. */
export function TextSearch(props: { onOpen(hit: api.Hit): void; onOpenSubject(subject: string): void }) {
  const [query, setQuery] = useState("");
  const [choice, setChoice] = useState<Exclude<DateChoice, object>>("any");
  const [hits, setHits] = useState<api.Hit[]>([]);
  const [status, setStatus] = useState<"ok" | "indexing" | "error">("ok");

  useEffect(() => {
    let live = true;
    const run = () => {
      const { fromMs, toMs } = dateRange(choice, new Date());
      const filtered = query.trim() !== "" || choice !== "any";
      if (!filtered) return setHits([]);
      api
        .searchThoughts(query, fromMs, toMs)
        .then((h) => live && (setHits(h), setStatus("ok")))
        .catch((e: unknown) => live && (setHits([]), setStatus(e === "Indexing" ? "indexing" : "error")));
    };
    const t = window.setTimeout(run, 120);
    const off = api.onIndexChanged(run);
    return () => {
      live = false;
      window.clearTimeout(t);
      void off.then((f) => f());
    };
  }, [query, choice]);

  return (
    <Command label="Note search" shouldFilter={false}>
      <Command.Input autoFocus placeholder="Search notes: words, #tag, [[note]]…" value={query} onValueChange={setQuery} />
      <div className="date-chips" role="group" aria-label="When">
        {CHOICES.map((c) => (
          <button key={c.id} aria-pressed={choice === c.id} onClick={() => setChoice(c.id)}>
            {c.label}
          </button>
        ))}
      </div>
      <Command.List>
        {/^#[\p{L}][\p{L}\p{N}_\-/]*$/u.test(query.trim()) && (
          <Command.Item value="open-as-timeline" onSelect={() => props.onOpenSubject(query.trim().toLowerCase())}>
            Open {query.trim()} as timeline
          </Command.Item>
        )}
        {status === "indexing" && <Command.Empty>Indexing…</Command.Empty>}
        {status === "error" && <Command.Empty>Search is not available right now.</Command.Empty>}
        {status === "ok" && (query.trim() || choice !== "any") && hits.length === 0 && (
          <Command.Empty>No matching thoughts</Command.Empty>
        )}
        {hits.map((h) => (
          <Command.Item key={`${h.path}:${h.line}`} value={`${h.path}:${h.line}`} onSelect={() => props.onOpen(h)}>
            <div className="hit">
              <div className="hit-head">
                <span className="hit-title">{h.title}</span>
                <span className="hit-when">{when(h.date_ms)}</span>
              </div>
              <div className="hit-excerpt">
                <Excerpt text={h.excerpt} />
              </div>
            </div>
          </Command.Item>
        ))}
      </Command.List>
    </Command>
  );
}
