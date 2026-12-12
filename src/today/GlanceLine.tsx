import { Fragment, useEffect, useRef, useState } from "react";
import * as api from "../lib/api";
import { useRefresh } from "./Card";
import { loadUnit, saveUnit, type Unit } from "./weather";
import { WeatherSheet } from "./WeatherSheet";
import { portfolioPct } from "./cards";
import { spentToday, weatherGlance, type GlanceItem } from "./glance";
import type { useHabitsToday } from "./HabitsTodayCard";
import { formatCents } from "../money/parse";
import { iso } from "../habits/stats";
import { emit, on } from "../lib/events";

/** One line: weather · habits · stocks · spent today. Habits come from the caller (Today already loads them). */
export function GlanceLine({ habits }: { habits: ReturnType<typeof useHabitsToday> }) {
  const [list, setList] = useState<api.CityWeather[] | undefined>(undefined);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  const [unit, setUnit] = useState<Unit>(loadUnit);
  const [pct, setPct] = useState<number | null>(null);
  const [spent, setSpent] = useState(0);

  // Only the newest load may write: an older, slower one must not bring back an old city list.
  const seq = useRef(0);
  const load = () => {
    const n = ++seq.current;
    return api.todayWeather().then(
      (x) => {
        if (n !== seq.current) return;
        setList(x);
        setFailed(false);
      },
      () => n === seq.current && setFailed(true),
    );
  };
  useRefresh(() => void load(), 30 * 60_000);
  useEffect(() => on("weather-edit", () => setOpen(true)), []);

  const loadMoney = () => {
    const day = iso(new Date());
    void api.moneyData(day, day).then((d) => setSpent(spentToday(d.entries, day)), () => {});
    void api
      .investData()
      .then((d) => setPct(portfolioPct(d.trades, d.prices)))
      .catch(() => {}); // keep the last value
  };
  useRefresh(loadMoney, 30 * 60_000);
  // An entry added in Finance shows when the owner comes back to this window.
  useEffect(() => {
    window.addEventListener("focus", loadMoney);
    return () => window.removeEventListener("focus", loadMoney);
  }, []);

  const w = weatherGlance(list, failed, unit);
  const items: (GlanceItem | "error")[] = [];
  if (w) items.push(w);
  if (habits.rows.length) items.push({ key: "habits", text: `Habits ${habits.done} of ${habits.rows.length}` });
  if (pct !== null) items.push({ key: "stocks", text: `Stocks ${pct >= 0 ? "+" : "−"}${Math.abs(pct).toFixed(1)}%` });
  if (spent > 0) items.push({ key: "spent", text: `Spent ${formatCents(spent)} today` });

  const retry = (
    <button className="card-link" onClick={() => void load()}>
      Retry
    </button>
  );

  return (
    <>
      <div className="glance-line-row">
        {items.map((it, i) => (
          <Fragment key={it === "error" ? "weather" : it.key}>
            {i > 0 && " · "}
            {it === "error" ? (
              <span className="glance-item stale">Weather unavailable · {retry}</span>
            ) : it.key === "weather" ? (
              <span className={it.stale ? "glance-item stale" : "glance-item"}>
                <button className="card-link" title="Show the week" onClick={() => setOpen(true)}>
                  {it.text}
                </button>
                {it.stale && <> · {retry}</>}
              </span>
            ) : (
              <span className="glance-item">{it.text}</span>
            )}
          </Fragment>
        ))}
      </div>
      {open && (
        <WeatherSheet
          list={list ?? []}
          unit={unit}
          onUnit={(u) => {
            setUnit(u);
            saveUnit(u);
          }}
          onSaved={async () => {
            await load();
            emit("settings-changed");
          }}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}
