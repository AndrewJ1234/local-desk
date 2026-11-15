import { useState } from "react";
import * as api from "../lib/api";
import { Card, useRefresh, type CardVariant } from "./Card";

export function WeatherCard({ variant }: { variant: CardVariant }) {
  /** undefined = not loaded yet, null = no city chosen. Kept when a later load fails. */
  const [w, setW] = useState<api.Weather | null | undefined>(undefined);
  const [failed, setFailed] = useState(false);
  const [changing, setChanging] = useState(false);
  const [text, setText] = useState("");
  const [matches, setMatches] = useState<api.City[] | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const load = () =>
    api.todayWeather().then(
      (x) => {
        setW(x);
        setFailed(false);
      },
      () => setFailed(true),
    );
  useRefresh(() => void load(), 30 * 60_000);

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
  const pick = async (c: api.City) => {
    try {
      await api.weatherSetCity(c);
      setChanging(false);
      setMatches(null);
      setText("");
      setMessage(null);
      await load();
    } catch (e) {
      setMessage(String(e));
    }
  };

  const picker = (
    <>
      <li>
        <input
          className="card-input"
          placeholder={w ? "Change city" : "Add your city"}
          value={text}
          autoFocus={changing}
          aria-label="City"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") void find();
            else if (e.key === "Escape") setChanging(false);
          }}
        />
      </li>
      {message && <li className="card-faint">{message}</li>}
      {matches?.map((c) => (
        <li key={`${c.lat},${c.lon},${c.label}`} className="card-pick" onClick={() => void pick(c)}>
          {c.label}
        </li>
      ))}
    </>
  );

  let body;
  if (changing || w === null) body = picker;
  else if (w === undefined) body = <li className="card-faint">{failed ? "Can't reach the weather right now." : "Loading…"}</li>;
  else
    body = (
      <>
        <li>
          <span className="card-temp">{w.temp_f}°</span>
          <span>{w.condition}</span>
        </li>
        <li className="card-faint">
          H {w.high_f}° L {w.low_f}°
        </li>
        {w.rain && <li className="card-faint">{w.rain}</li>}
      </>
    );

  return (
    <Card
      variant={variant}
      title="Weather"
      meta={
        w && !changing ? (
          <button className="card-link" title="Change city" onClick={() => setChanging(true)}>
            {w.city}
          </button>
        ) : undefined
      }
    >
      {body}
    </Card>
  );
}
