import { useEffect, useState } from "react";
import * as api from "../lib/api";
import { MAX_CITIES, dayName, deg, moveUp, sky, type Unit } from "./weather";
import { WxIcon } from "./WxIcon";

/** Every city with its 7-day row; add, remove and reorder cities; °F/°C switch. */
export function WeatherSheet(props: {
  list: api.CityWeather[];
  unit: Unit;
  onUnit(u: Unit): void;
  /** The city list was saved: reload the forecasts. */
  onSaved(): Promise<unknown>;
  onClose(): void;
}) {
  const { list, unit } = props;
  const [text, setText] = useState("");
  const [matches, setMatches] = useState<api.City[] | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  // Edits wait until the last save has reloaded, so each one builds on the saved list.
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && props.onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [props.onClose]);

  const save = async (cities: api.City[]) => {
    setBusy(true);
    try {
      await api.weatherSetCities(cities);
      setMessage(null);
      await props.onSaved();
    } catch (e) {
      setMessage(String(e));
    } finally {
      setBusy(false);
    }
  };
  const cities = list.map((c) => c.city);

  const find = async () => {
    const name = text.trim();
    if (!name) return;
    try {
      const found = (await api.weatherFindCity(name)).slice(0, 5);
      setMatches(found);
      setMessage(found.length ? null : "No city found.");
    } catch (e) {
      setMatches(null);
      setMessage(String(e));
    }
  };
  const add = async (c: api.City) => {
    setMatches(null);
    setText("");
    await save([...cities, c]);
  };

  return (
    <div className="sheet-backdrop" onClick={props.onClose}>
      <div className="sheet weather-sheet" role="dialog" aria-label="Weather" onClick={(e) => e.stopPropagation()}>
        <div className="weather-head">
          <h2>Weather</h2>
          <div className="segmented" role="group" aria-label="Unit">
            {(["f", "c"] as const).map((u) => (
              <button key={u} aria-pressed={unit === u} onClick={() => props.onUnit(u)}>
                °{u.toUpperCase()}
              </button>
            ))}
          </div>
        </div>

        {list.map(({ city, now }, i) => (
          <section key={`${city.lat},${city.lon}`} className="weather-city">
            <div className="weather-city-head">
              <span className="weather-city-name">{city.label}</span>
              {now ? (
                <span className="weather-now">
                  {deg(now.temp_c, unit)}° {now.condition}
                </span>
              ) : (
                <span className="card-faint">Can't reach the weather</span>
              )}
              <span className="weather-acts">
                {i > 0 && (
                  <button
                    className="card-link"
                    disabled={busy}
                    title="Move up (the first city shows on Today)"
                    aria-label={`Move ${city.label} up`}
                    onClick={() => void save(moveUp(cities, i))}>
                    ↑
                  </button>
                )}
                <button className="card-link" disabled={busy} title="Remove" aria-label={`Remove ${city.label}`} onClick={() => void save(cities.filter((_, j) => j !== i))}>
                  ×
                </button>
              </span>
            </div>
            {now && (
              <div className="weather-days">
                {now.days.map((d, j) => (
                  <div key={d.date} className="weather-day" title={d.condition}>
                    <span className="weather-day-name">{dayName(d.date, j)}</span>
                    <span className="weather-glyph"><WxIcon sky={sky(d.code)} /></span>
                    <span>{deg(d.high_c, unit)}°</span>
                    <span className="card-faint">{deg(d.low_c, unit)}°</span>
                    <span className="weather-rain">{d.rain_pct !== null && d.rain_pct >= 30 ? `${d.rain_pct}%` : ""}</span>
                  </div>
                ))}
              </div>
            )}
          </section>
        ))}

        {list.length < MAX_CITIES ? (
          <div className="weather-add">
            <input
              className="card-input"
              placeholder={list.length ? "Add a city" : "Add your city"}
              value={text}
              autoFocus
              aria-label="City"
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") void find();
              }}
            />
            {matches?.map((c) => (
              <button key={`${c.lat},${c.lon},${c.label}`} className="weather-match" disabled={busy} onClick={() => void add(c)}>
                {c.label}
              </button>
            ))}
          </div>
        ) : (
          <p className="card-faint">At most {MAX_CITIES} cities.</p>
        )}
        {message && <p className="card-faint">{message}</p>}
      </div>
    </div>
  );
}
