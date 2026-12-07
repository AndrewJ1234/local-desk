// Habits workspace (step 4): a calm list (mockup v3) with line-graph trends below (mockup v6).
import { useCallback, useEffect, useMemo, useState } from "react";
import * as api from "../lib/api";
import type { Habit, HabitsData } from "../lib/api";
import { LineGraph } from "./LineGraph";
import { HabitEdit } from "./HabitEdit";
import {
  bestStreak,
  iso,
  markedRow,
  measuredRow,
  periodDays,
  streak,
  topSentence,
  trend,
  type Marks,
  type Period,
  type TrendRange,
} from "./stats";
import { on } from "../lib/events";

const PERIODS: [Period, string][] = [
  ["today", "Today"],
  ["week", "Week"],
  ["month", "Month"],
  ["year", "Year"],
];
const RANGES: [TrendRange, string][] = [
  ["12w", "12 weeks"],
  ["6m", "6 months"],
  ["year", "Year"],
];
function streakText(h: Habit, marks: Marks, today: Date): string {
  const best = bestStreak(h, marks, today);
  if (best === 0) return "";
  const cur = streak(h, marks, today);
  return cur > 0 ? `${cur}-${h.rhythm === "weekly" ? "week" : "day"} streak · best ${best}` : `best ${best}`;
}

const PERIOD_WORD: Record<Period, string> = { today: "Today", week: "This week", month: "This month", year: "This year" };
const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function duration(min: number): string {
  const h = Math.floor(min / 60);
  return h ? `${h}h ${String(Math.round(min % 60)).padStart(2, "0")}m` : `${Math.round(min)} min`;
}

function Segmented<T extends string>(props: { items: [T, string][]; value: T; onChange: (v: T) => void }) {
  return (
    <div className="seg" role="tablist">
      {props.items.map(([v, label]) => (
        <button
          key={v}
          role="tab"
          aria-selected={v === props.value}
          className={v === props.value ? "on" : ""}
          onClick={() => props.onChange(v)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

export function HabitsView() {
  const [period, setPeriod] = useState<Period>("week");
  const [range, setRange] = useState<TrendRange>("12w");
  const [habits, setHabits] = useState<Habit[]>([]);
  const [data, setData] = useState<HabitsData>({ marks: [], usage: [] });
  const [error, setError] = useState<string | null>(null);
  const [today, setToday] = useState(() => new Date());
  /** `undefined` = closed, `null` = new habit. */
  const [editing, setEditing] = useState<Habit | null | undefined>(undefined);

  const load = useCallback(async () => {
    const now = new Date();
    try {
      const from = iso(new Date(now.getFullYear() - 1, 0, 1)); // covers last year's "previous period"
      const [hs, d] = await Promise.all([api.habitsList(), api.habitsData(from, iso(now))]);
      setHabits(hs);
      setData(d);
      setToday(now);
      setError(null);
    } catch (e) {
      setError(String(e));
    }
  }, []);

  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), 60_000);
    const onNew = () => setEditing(null);
    const offs = [on("habits-changed", load), on("habit-new", onNew)];
    return () => {
      clearInterval(t);
      offs.forEach((off) => off());
    };
  }, [load]);

  const marks: Marks = useMemo(() => new Set(data.marks.map(([id, d]) => `${id}:${d}`)), [data]);
  const marked = habits.filter((h) => h.kind === "marked");
  const measured = habits.filter((h) => h.kind === "measured");
  const mRows = marked.map((h) => ({ h, r: markedRow(h, marks, period, today) }));
  const sRows = measured.map((h) => ({ h, r: measuredRow(h, data.usage, period, today) }));
  const top = topSentence([...mRows, ...sRows].map(({ h, r }) => ({ name: h.name, needsWork: r.needsWork, score: r.score })));
  const chromeNoSites =
    data.usage.some((u) => u.app === "Google Chrome") && !data.usage.some((u) => u.app === "Google Chrome" && u.domain);

  const toggle = async (h: Habit, day: string) => {
    try {
      await api.habitMark(h.id, day, !marks.has(`${h.id}:${day}`));
      await load();
    } catch (e) {
      setError(String(e));
    }
  };

  const days = periodDays(period, today);
  const t = iso(today);

  return (
    <div className="habits">
      <div className="habits-column">
        <header className="habits-header">
          <h1>Habits</h1>
          <Segmented items={PERIODS} value={period} onChange={setPeriod} />
        </header>
        {error && <p className="habits-error">{error}</p>}

        <p className="habits-focus">
          {top.work.length ? (
            <>
              {PERIOD_WORD[period]}, work on <b>{top.work[0]}</b>
              {top.work[1] && (
                <>
                  {" "}
                  and <b>{top.work[1]}</b>
                </>
              )}
              .{top.well && ` ${top.well} is going well.`}
            </>
          ) : (
            `Everything is on track ${period === "today" ? "today" : PERIOD_WORD[period].toLowerCase()}.`
          )}
        </p>

        <div className="habits-label">
          Body and care
          <button className="habits-add" title="New habit" aria-label="New habit" onClick={() => setEditing(null)}>
            +
          </button>
        </div>
        <ul className="habits-card">
          {mRows.map(({ h, r }) => (
            <li key={h.id}>
              <button className="habits-name" onClick={() => setEditing(h)}>
                {h.name}
                {streakText(h, marks, today) && <span className="habits-note"> · {streakText(h, marks, today)}</span>}
              </button>
              {h.rhythm === "weekly" && period === "week" ? (
                <span className="habits-note">weekly</span>
              ) : (
                r.dots.length > 0 && (
                  <span className="habits-dots">
                    {r.dots.map((on, i) => {
                      const day = period === "week" ? days[i] : t;
                      return (
                        <button
                          key={i}
                          className={on ? "dot on" : "dot"}
                          disabled={day > t}
                          aria-pressed={on}
                          title={period === "week" ? WEEKDAYS[i] : "Today"}
                          aria-label={`${h.name}, ${period === "week" ? WEEKDAYS[i] : "today"}`}
                          onClick={() => void toggle(h, day)}
                        />
                      );
                    })}
                  </span>
                )
              )}
              <span className={r.needsWork ? "habits-value needs" : "habits-value"}>
                {h.rhythm === "weekly" && period === "week" ? (
                  <button className="habits-link" onClick={() => void toggle(h, t)}>
                    {r.done ? "Done" : "Not yet"}
                  </button>
                ) : period === "today" ? (
                  r.done ? "Done" : "Not yet"
                ) : period === "week" ? (
                  `${r.done} of ${r.target}`
                ) : (
                  `${r.done} / ${r.target} ${h.rhythm === "weekly" ? "weeks" : "days"}`
                )}
              </span>
            </li>
          ))}
        </ul>

        <div className="habits-label">Screen time on this Mac</div>
        <ul className="habits-card">
          {sRows.map(({ h, r }) => (
            <li key={h.id}>
              <button className="habits-name" onClick={() => setEditing(h)}>
                {h.name}
                {h.direction === "limit" && <span className="habits-note"> · limit {h.limit_min} min a day</span>}
              </button>
              <span className="habits-meter">
                <span className={r.needsWork ? "needs" : ""} style={{ width: `${Math.round(r.share * 100)}%` }} />
              </span>
              <span className={r.needsWork ? "habits-value needs" : "habits-value"}>{duration(r.minutes)}</span>
            </li>
          ))}
        </ul>
        {chromeNoSites && (
          <p className="habits-hint">
            To see sites, allow big-app in System Settings → Privacy &amp; Security → Automation.
          </p>
        )}

        <header className="habits-header habits-trends-header">
          <h2>Trends</h2>
          <Segmented items={RANGES} value={range} onChange={setRange} />
        </header>
        <ul className="habits-card">
          {habits.map((h) => {
            const tr = trend(h, marks, data.usage, range, today);
            return (
              <li key={h.id} className="habits-trend">
                <div className="habits-trend-text">
                  <div className="habits-trend-name">{h.name}</div>
                  <div className="habits-trend-sentence">{tr.sentence}</div>
                </div>
                {tr.avg !== null && (
                  <LineGraph
                    points={tr.points}
                    avg={tr.avg}
                    color={tr.good ? "var(--accent)" : "var(--danger-text)"}
                    unit={h.kind === "measured" ? "min/day" : h.rhythm === "weekly" ? "times" : "days"}
                    label={`${h.name}: ${tr.sentence}`}
                  />
                )}
              </li>
            );
          })}
        </ul>
      </div>
      {editing !== undefined && (
        <HabitEdit
          habit={editing}
          onClose={(changed) => {
            setEditing(undefined);
            if (changed) void load();
          }}
        />
      )}
    </div>
  );
}
