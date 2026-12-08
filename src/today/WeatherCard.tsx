import { useEffect, useRef, useState } from "react";
import * as api from "../lib/api";
import { Card, useRefresh } from "./Card";
import { deg, glyph, loadUnit, saveUnit, type Unit } from "./weather";
import { WeatherSheet } from "./WeatherSheet";
import { Spark } from "./Spark";
import { emit, on } from "../lib/events";

/** Other cities shown as rows under the first one; the rest are "+N more". */
const MORE_ROWS = 3;

/** Today's glance cell: the first city now. A click opens the sheet with every city's week. */
export function WeatherCard() {
  /** undefined = not loaded yet. Kept when a later load fails. */
  const [list, setList] = useState<api.CityWeather[] | undefined>(undefined);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  const [unit, setUnit] = useState<Unit>(loadUnit);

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

  const changeUnit = (u: Unit) => {
    setUnit(u);
    saveUnit(u);
  };

  const first = list?.[0];
  const w = first?.now;
  const today = w?.days[0];
  let body;
  if (list === undefined) body = <li className="card-faint">{failed ? "Can't reach the weather right now." : "Loading…"}</li>;
  else if (!first)
    body = (
      <>
        <li className="glance-big card-faint">—</li>
        <li className="glance-line">No city yet</li>
        <li className="glance-line">
          <button className="card-link glance-add" onClick={() => setOpen(true)}>
            Add a city
          </button>
        </li>
      </>
    );
  else if (!w) body = <li className="card-faint">Can't reach the weather right now.</li>;
  else
    body = (
      <>
        <li className="glance-big card-pick" title="Show the week" onClick={() => setOpen(true)}>
          {deg(w.temp_c, unit)}°<small>{w.condition}</small>
        </li>
        <li className="glance-line">
          {today && `H ${deg(today.high_c, unit)}° · L ${deg(today.low_c, unit)}°`}
          {w.rain && ` · ${w.rain}`}
        </li>
        <Spark values={w.days.map((d) => d.high_c)} />
        {list.slice(1, 1 + MORE_ROWS).map(({ city, now }) => (
          <li key={`${city.lat},${city.lon}`} className="glance-city card-pick" title={city.label} onClick={() => setOpen(true)}>
            <span className="glance-city-name">{city.label.split(",")[0]}</span>
            {now ? (
              <>
                <span className="weather-glyph">{glyph(now.code)}</span>
                <span>{deg(now.temp_c, unit)}°</span>
                <span className="card-faint">
                  {now.days[0] && `H${deg(now.days[0].high_c, unit)} L${deg(now.days[0].low_c, unit)}`}
                </span>
              </>
            ) : (
              <span className="card-faint">—</span>
            )}
          </li>
        ))}
        {list.length > 1 + MORE_ROWS && (
          <li className="glance-city">
            <button className="card-link card-faint" onClick={() => setOpen(true)}>
              +{list.length - 1 - MORE_ROWS} more
            </button>
          </li>
        )}
      </>
    );

  return (
    <>
      <Card
        className="glance-cell"
        title="Weather"
        meta={
          first ? (
            <button className="card-link" title="Show the week and other cities" onClick={() => setOpen(true)}>
              {first.city.label}
              {list && list.length > 1 && ` +${list.length - 1}`}
            </button>
          ) : undefined
        }
      >
        {body}
      </Card>
      {open && (
        <WeatherSheet
          list={list ?? []}
          unit={unit}
          onUnit={changeUnit}
          onSaved={async () => { await load(); emit("settings-changed"); }}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}
