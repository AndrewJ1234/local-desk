import { useEffect, useRef, useState } from "react";
import * as api from "../lib/api";
import { useRefresh } from "./Card";
import { areaPath, clock, dayName, deg, linePath, loadUnit, saveUnit, sky, wind, type Unit } from "./weather";
import { WeatherSheet } from "./WeatherSheet";
import { WxIcon } from "./WxIcon";
import { emit, on } from "../lib/events";

/** The first city's week as day tiles; today's detail starts open, a click opens another day. Owns the weather sheet (cities, unit). */
export function WeekStrip() {
  const [list, setList] = useState<api.CityWeather[] | undefined>(undefined);
  const [failed, setFailed] = useState(false);
  const [sheet, setSheet] = useState(false);
  const [unit, setUnit] = useState<Unit>(loadUnit);
  const [pick, setPick] = useState<number | null>(0);
  const weekRef = useRef<HTMLDivElement>(null);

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
  useEffect(() => on("weather-edit", () => setSheet(true)), []);
  useEffect(() => {
    if (pick === null) return;
    // Esc closes the day only when nothing else wants it: not while the sheet is open, a field is typed in,
    // or Today is a hidden (inert) workspace — it stays mounted, so its listener hears every pane's Esc.
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && e.target.closest("input, textarea, [contenteditable]");
      const hidden = !weekRef.current || weekRef.current.closest("[inert]");
      if (e.key === "Escape" && !sheet && !typing && !hidden && !e.defaultPrevented) setPick(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pick, sheet]);

  const first = list?.[0];
  const days = first?.now?.days ?? [];
  const day = pick !== null ? days[pick] : undefined;
  const retry = (
    <button className="card-link" onClick={() => void load()}>
      Retry
    </button>
  );

  return (
    <>
      {days.length > 0 ? (
        <div className="week" ref={weekRef}>
          <div className="week-strip">
            {days.map((d, i) => (
              <button
                key={d.date}
                aria-pressed={pick === i}
                aria-label={`${dayName(d.date, i, "long")}, ${d.condition}, high ${deg(d.high_c, unit)}°, low ${deg(d.low_c, unit)}°`}
                onClick={() => setPick(pick === i ? null : i)}>
                <span className="week-day">{dayName(d.date, i)}</span>
                <span className="week-temps">
                  <WxIcon sky={sky(d.code)} size={18} />
                  {deg(d.high_c, unit)}° <span className="card-faint">{deg(d.low_c, unit)}°</span>
                </span>
              </button>
            ))}
          </div>
          {failed && <div className="week-error card-faint">Out of date · {retry}</div>}
          {day && pick !== null && (
            <DayDetail
              day={day}
              name={dayName(day.date, pick, "long")}
              unit={unit}
              city={first!.city.label.split(",")[0]}
              onCities={() => setSheet(true)}
            />
          )}
        </div>
      ) : (
        (failed || (first && !first.now)) && <div className="week-error card-faint">Weather unavailable · {retry}</div>
      )}
      {sheet && (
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
          onClose={() => setSheet(false)}
        />
      )}
    </>
  );
}

const W = 600;
const H = 60;
const hourLabel = (h: number) => new Date(2000, 0, 1, h).toLocaleTimeString(undefined, { hour: "numeric" });

/** One day: a few facts and the hourly temperature and rain chance as two lines. */
function DayDetail(p: { day: api.Day; name: string; unit: Unit; city: string; onCities(): void }) {
  const { day, unit } = p;
  const temps = day.hour_temps_c;
  const known = temps.filter((t): t is number => t !== null);
  const lo = Math.min(...known);
  const hi = Math.max(...known);
  const facts: [string, string][] = [];
  if (day.feels_c !== null) facts.push(["Feels like", `${deg(day.feels_c, unit)}°`]);
  if (day.wind_kmh !== null) facts.push(["Wind", wind(day.wind_kmh, unit)]);
  if (day.rain_pct !== null) facts.push(["Rain", `${day.rain_pct}%`]);
  if (day.sunrise) facts.push(["Sunrise", clock(day.sunrise)]);
  if (day.sunset) facts.push(["Sunset", clock(day.sunset)]);

  return (
    <div className="day-detail">
      <div className="day-detail-head">
        <b>{p.name}</b>
        <button className="card-link day-detail-city" title="All cities, °F / °C" onClick={p.onCities}>
          {p.city}
        </button>
      </div>
      <div className="day-facts">
        {facts.map(([k, v]) => (
          <span key={k}>
            {k} <b>{v}</b>
          </span>
        ))}
      </div>
      {known.length > 1 && (
        <>
          <svg className="day-chart" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={`Hourly temperature ${deg(lo, unit)}° to ${deg(hi, unit)}°`}>
            <path className="day-chart-rain" d={areaPath(day.hour_rain, W, H, (v) => 1 - v / 100)} />
            <path className="day-chart-temp" d={linePath(temps, W, H, (v) => 0.1 + ((hi - v) / (hi - lo || 1)) * 0.8)} />
          </svg>
          <div className="day-hours">
            {[0, 6, 12, 18, 23].map((h) => (
              <span key={h}>{hourLabel(h)}</span>
            ))}
          </div>
          <div className="day-key">
            <i /> temperature <i className="rain" /> rain chance
          </div>
        </>
      )}
    </div>
  );
}
