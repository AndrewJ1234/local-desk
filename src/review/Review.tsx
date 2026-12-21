// Weekly Review page (mockups H compact / G expanded). Numbers come from code; only the
// summary and rule wording come from the local model, and both are tagged as such.
import { useEffect, useRef, useState } from "react";
import {
  errorText,
  habitsData,
  habitsList,
  moneyData,
  reviewCounts,
  reviewLoad,
  reviewRule,
  reviewSummary,
  aboutMeStatus,
  type ReviewNote,
} from "../lib/api";
import { LineGraph } from "../habits/LineGraph";
import { addDays, duration, iso } from "../habits/stats";
import { loadPrefs, setPrefs } from "../settings/prefs";
import { dollars, heatmap, habitRows, isEmpty, ref, sum, topSpending, weekNumbers, type Stat, type WeekData } from "./numbers";
import { findFacts } from "./patterns";
import { isoWeek, mondayOf, shiftWeek, weekTitle } from "./week";
import { UsedLine, type AboutMeStatus } from "./UsedLine";
import "./review.css";

type View = "compact" | "expanded";
const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

const numberLine = (s: Stat) => `${s.label} ${s.value}${s.change ? ` (${s.change})` : ""}`;

/** First sentence of the summary, at most 140 characters. */
function firstLine(text: string): string {
  const s = text.split(/(?<=[.!?])\s/)[0];
  return s.length <= 140 ? s : `${s.slice(0, 139).replace(/\s+\S*$/, "")}…`;
}

async function loadWeek(monday: Date, today: Date): Promise<WeekData> {
  const from = iso(addDays(monday, -7));
  const to = iso(addDays(monday, 6));
  const r = ref(monday, today);
  const monthStart = iso(new Date(r.getFullYear(), r.getMonth(), 1));
  const [habits, hd, md, counts] = await Promise.all([
    habitsList(),
    habitsData(from, to),
    moneyData(monthStart < from ? monthStart : from, to),
    reviewCounts(from, to),
  ]);
  return {
    habits,
    marks: new Set(hd.marks.map(([id, d]) => `${id}:${d}`)),
    usage: hd.usage,
    entries: md.entries,
    budgetCents: md.budget_cents,
    counts,
  };
}

export function Review({ onClose }: { onClose: () => void }) {
  const [monday, setMonday] = useState(() => mondayOf(new Date()));
  const [view, setView] = useState<View>(() => loadPrefs().reviewView);
  const [data, setData] = useState<WeekData | null>(null);
  const [note, setNote] = useState<ReviewNote | null>(null);
  const [aiLine, setAiLine] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [used, setUsed] = useState<AboutMeStatus>(null);
  const current = useRef("");
  const root = useRef<HTMLDivElement>(null);
  const [ruling, setRuling] = useState(false);

  const toggleView = () =>
    setView((v) => {
      const next = v === "compact" ? "expanded" : "compact";
      setPrefs({ reviewView: next });
      return next;
    });

  // Accepts a review response only while its week is still on screen.
  const accept = (week: string, mon: Date, n: ReviewNote | null) => {
    if (current.current === week && n && n.week === isoWeek(mon)) setNote(n);
  };

  const summarize = (d: WeekData, mon: Date, regenerate: boolean) => {
    const week = iso(mon);
    const today = new Date();
    setBusy(true);
    setAiLine(null);
    reviewSummary(week, weekNumbers(d, mon, today).map(numberLine), findFacts(d, mon, today), regenerate)
      .then((n) => accept(week, mon, n))
      .catch((e) => current.current === week && setAiLine(errorText(e)))
      .finally(() => current.current === week && setBusy(false));
  };

  useEffect(() => {
    const week = iso(monday);
    current.current = week;
    setData(null);
    setNote(null);
    setAiLine(null);
    setBusy(false);
    let timer = 0;
    loadWeek(monday, new Date())
      .then(async (d) => {
        if (current.current !== week) return;
        setData(d);
        const n = await reviewLoad(week);
        if (n) accept(week, monday, n);
        // Wait until the week has been on screen a moment, so paging with ⌘[ doesn't queue a model run per week.
        else if (current.current === week && !isEmpty(d, monday))
          timer = window.setTimeout(() => current.current === week && summarize(d, monday, false), 1000);
      })
      .catch((e) => current.current === week && setAiLine(errorText(e)));
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [monday]);

  // Re-read after each new summary (a regenerate swaps `note`), so the line matches the note the model saw.
  const hasSummary = !!note?.summary;
  useEffect(() => {
    setUsed(null);
    if (!hasSummary) return;
    let live = true;
    aboutMeStatus().then((s) => live && setUsed(s)).catch(() => {});
    return () => {
      live = false;
    };
  }, [note, hasSummary]);

  const go = (n: number) => {
    const next = shiftWeek(monday, n, new Date());
    if (next) setMonday(next);
  };

  useEffect(() => {
    // Same guard as WeekStrip: Today stays mounted as a hidden (inert) workspace, so this listener
    // hears every pane's keys; act only when the page is visible and nothing else took the key.
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && e.target.closest("input, textarea, [contenteditable]");
      const hidden = !root.current || root.current.closest("[inert]");
      if (e.defaultPrevented || typing || hidden) return;
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.metaKey && e.altKey && e.code === "KeyR") {
        e.preventDefault();
        toggleView();
      } else if (e.metaKey && (e.key === "[" || e.key === "]")) {
        e.preventDefault();
        go(e.key === "[" ? -1 : 1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const today = new Date();
  const empty = data !== null && isEmpty(data, monday);
  const rule = (r: string, add: boolean) => {
    const week = iso(monday);
    setRuling(true);
    reviewRule(week, r, add)
      .then((n) => accept(week, monday, n))
      .catch((e) => current.current === week && setAiLine(errorText(e)))
      .finally(() => setRuling(false));
  };

  return (
    <div className="today" ref={root}>
      <div className="today-page review">
        <header className="review-head">
          <h1>{weekTitle(monday)}</h1>
          <span className="review-nav">
            {weekTitle(addDays(monday, -7)).replace("Week of ", "")}
            <button className="review-quiet" onClick={() => go(-1)} aria-label="Previous week">
              <kbd>⌘[</kbd>
            </button>
            <button className="review-quiet" onClick={() => go(1)} disabled={!shiftWeek(monday, 1, today)} aria-label="Next week">
              <kbd>⌘]</kbd>
            </button>
          </span>
          <span className="review-tools">
            <span className="review-toggle">
              {(["compact", "expanded"] as const).map((v) => (
                <button key={v} className="review-quiet" aria-pressed={view === v} onClick={() => view !== v && toggleView()}>
                  {v === "compact" ? "Compact" : "Expanded"}
                </button>
              ))}
              <kbd>⌘⌥R</kbd>
            </span>
            <button className="review-quiet" disabled={busy || !data || empty} onClick={() => data && summarize(data, monday, true)}>
              Regenerate
            </button>
            <button className="review-quiet" onClick={onClose} aria-label="Back to Today">
              <kbd>Esc</kbd>
            </button>
          </span>
        </header>

        {empty ? (
          <p className="review-empty">Nothing recorded this week.</p>
        ) : (
          <>
            {data && <Body d={data} monday={monday} today={today} view={view} />}
            <Summary used={used} note={note} aiLine={aiLine} busy={busy} view={view} onMore={() => view === "compact" && toggleView()} />
            {note && note.rules.length > 0 && (
              <section className="review-sec">
                <h2 className="today-label">Patterns → rules</h2>
                {note.rules.map((r) => (
                  <div key={r.rule} className="review-rule">
                    <span className="review-grow">
                      {r.rule}
                      <span className="review-why">
                        {r.why} <span className="review-faint">· {r.source}</span>
                      </span>
                    </span>
                    <button className="review-btn" disabled={ruling || busy} onClick={() => rule(r.rule, true)}>
                      Add to My rules
                    </button>
                    <button className="review-btn" disabled={ruling || busy} onClick={() => rule(r.rule, false)}>
                      Dismiss
                    </button>
                  </div>
                ))}
              </section>
            )}
            {note && <p className="review-foot">Suggested on your Mac by the local model; nothing leaves the machine.</p>}
          </>
        )}
      </div>
    </div>
  );
}

function Body({ d, monday, today, view }: { d: WeekData; monday: Date; today: Date; view: View }) {
  const stats = weekNumbers(d, monday, today);
  const spent = stats.find((s) => s.label === "Spent");
  const top = topSpending(d, monday);
  return (
    <>
      <div className="review-stats">
        {stats.map((s) => (
          <StatCell key={s.label} s={s} sentence={view === "expanded"} />
        ))}
      </div>
      <div className="review-cols">
        <Heatmap d={d} monday={monday} />
        <div>
          <Habits d={d} monday={monday} today={today} />
          {view === "expanded" && (
            <section className="review-sec">
              <h2 className="today-label">
                Spending<span className="card-meta review-num">{spent?.value}</span>
              </h2>
              {top.map((t, i) => (
                <div key={i} className="review-row">
                  <span className="review-grow">{t.item}</span>
                  <span className="review-num review-muted">{dollars(t.cents)}</span>
                </div>
              ))}
            </section>
          )}
        </div>
      </div>
    </>
  );
}

function StatCell({ s, sentence }: { s: Stat; sentence: boolean }) {
  const money = s.label === "Spent";
  const scale = (v: number) => Math.round(money ? v / 100 : v);
  const unit = money ? "dollars" : s.label === "Focus time" ? "min" : s.label === "Ideas captured" ? "ideas" : "kept";
  return (
    <div className="review-stat">
      <div className="review-stat-label">{s.label}</div>
      <div className="review-stat-value">
        {s.value}
        {s.change && <span className="review-change">{s.change}</span>}
      </div>
      {sentence && <div className="review-sentence">{s.sentence}</div>}
      <LineGraph
        points={s.points.map((v, i) => ({ label: DAYS[i], value: scale(v) }))}
        prev={s.prev?.map(scale)}
        color="var(--accent)"
        unit={unit}
        label={`${s.label}: ${s.value}`}
      />
    </div>
  );
}

function Heatmap({ d, monday }: { d: WeekData; monday: Date }) {
  const rows = heatmap(d, monday);
  const max = Math.max(1, ...rows.flatMap((r) => r.days));
  // 5 neutral steps: 0 = nothing, 1–4 = share of the week's busiest cell.
  const level = (s: number) => (s === 0 ? 0 : Math.ceil((s / max) * 4));
  return (
    <section className="review-sec">
      <h2 className="today-label">When you worked</h2>
      <table className="review-heat">
        <tbody>
          {rows.map((r) => (
            <tr key={r.name} className={r.caution ? "caution" : undefined}>
              <th className="review-heat-name" title={r.name}>
                {r.name}
              </th>
              {r.days.map((s, i) => (
                <td key={i} className={`review-cell l${level(s)}`} title={`${DAYS[i]} · ${duration(s / 60)}`} />
              ))}
              <td className="review-heat-total review-num">{duration(r.total / 60)}</td>
            </tr>
          ))}
          <tr>
            <th />
            {DAYS.map((x, i) => (
              <td key={i} className="review-heat-day">
                {x[0]}
              </td>
            ))}
            <td />
          </tr>
        </tbody>
      </table>
    </section>
  );
}

function Habits({ d, monday, today }: { d: WeekData; monday: Date; today: Date }) {
  const rows = habitRows(d, monday, today);
  if (rows.length === 0) return null;
  return (
    <section className="review-sec">
      <h2 className="today-label">Habits</h2>
      {rows.map((h) => (
        <div key={h.name} className="review-row">
          <span className="review-grow">{h.name}</span>
          {h.dots && (
            <span className="review-dots" aria-label={`${sum(h.dots.map(Number))} of 7 days`}>
              {h.dots.map((on, i) => (
                <i key={i} className={on ? "on" : undefined} />
              ))}
            </span>
          )}
          <span className="review-count review-num">
            {h.done}/{h.target}
          </span>
        </div>
      ))}
    </section>
  );
}

function Summary(props: { used: AboutMeStatus; note: ReviewNote | null; aiLine: string | null; busy: boolean; view: View; onMore: () => void }) {
  const { note, aiLine, busy, view } = props;
  const body = busy ? (
    <p className="review-muted">Writing summary…</p>
  ) : aiLine ? (
    <p className="review-muted">{aiLine}</p>
  ) : note?.summary ? (
    <>
      <p className="review-summary">
        {view === "compact" ? firstLine(note.summary) : note.summary}
        <span className="review-tag">local AI</span>
        {view === "compact" && (
          <button className="review-link" onClick={props.onMore}>
            More
          </button>
        )}
      </p>
      <UsedLine status={props.used} />
    </>
  ) : null;
  if (!body) return null;
  return (
    <section className="review-sec">
      <h2 className="today-label">Summary</h2>
      {body}
    </section>
  );
}
