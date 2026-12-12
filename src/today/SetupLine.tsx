import { Fragment, useState } from "react";
import * as api from "../lib/api";
import { useRefresh } from "./Card";
import { emit } from "../lib/events";
import { shell } from "../shell/actions";

export type Missing = { city: boolean; habits: boolean; calendar: boolean; holdings: boolean };

/** City and holdings are checked with the same calls WeekStrip and Finance make; habits and calendar come from Today. */
export function useSetupMissing(habits: boolean, calendar: boolean): Missing {
  const [city, setCity] = useState(false);
  const [holdings, setHoldings] = useState(false);
  useRefresh(() => {
    void api.todayWeather().then((l) => setCity(l.length === 0), () => {});
    void api.investData().then((d) => setHoldings(d.trades.length === 0), () => {});
  }, 30 * 60_000);
  return { city, habits, calendar, holdings };
}

/** One quiet line of things still to set up; renders nothing once all are done. */
export function SetupLine({ missing, onConnect }: { missing: Missing; onConnect: () => void }) {
  const items: [boolean, string, string | null, () => void][] = [
    [missing.city, "Add a city", null, () => emit("weather-edit")],
    [missing.habits, "Add habits", "⌘5", () => shell.switchWorkspace("habits")],
    [missing.calendar, "Connect Calendar", null, onConnect],
    [missing.holdings, "Add holdings", "⌘6", () => shell.switchWorkspace("finance")],
  ];
  const shown = items.filter(([m]) => m);
  if (!shown.length) return null;
  return (
    <div className="setup-line">
      <span className="setup-prefix">Set up:</span>
      {shown.map(([, label, key, act], i) => (
        <Fragment key={label}>
          {i > 0 && <span className="setup-prefix">·</span>}
          <button className="card-link" onClick={act}>
            {label}
            {key && <> <kbd>{key}</kbd></>}
          </button>
        </Fragment>
      ))}
    </div>
  );
}
