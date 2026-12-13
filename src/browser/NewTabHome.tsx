// New-tab home: shown above the folder cards on an empty tab. Settings → Browser picks the style:
// Minimal (a field and five sites) or Glance (date, browsing time, week graph, eight sites).
import { useEffect, useState } from "react";
import * as api from "../lib/api";
import { on } from "../lib/events";
import { loadPrefs } from "../settings/prefs";
import { duration } from "../habits/stats";
import { areaPath, linePath } from "../today/weather";
import { dailySeconds, lastDays, topSites } from "./newTab";

type Props = {
  /** Go to an address in this (empty) tab. */
  onGo(input: string): void;
  /** Open a URL in a new tab. */
  onOpenNew(url: string): void;
};

const W = 100;
const H = 60;
const WEEK = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function NewTabHome({ onGo, onOpenNew }: Props) {
  const [style, setStyle] = useState(() => loadPrefs().newTab);
  const [rows, setRows] = useState<api.UsageRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  // Fixed at mount so the fetched rows and the labels stay the same week past midnight.
  const [days] = useState(() => lastDays(new Date(), 7));

  useEffect(() => on("prefs-changed", () => setStyle(loadPrefs().newTab)), []);
  useEffect(() => {
    api.habitsData(days[0], days[6]).then((d) => setRows(d.usage), () => setFailed(true));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const sites = rows ? topSites(rows, style === "minimal" ? 5 : 8) : [];
  const site = (d: string) => (
    <button key={d} className="nt-site" title={d}
      onClick={(e) => (e.metaKey ? onOpenNew(`https://${d}`) : onGo(`https://${d}`))}>
      {d}
    </button>
  );
  const note = failed && <p className="nt-note">Couldn't read browsing history.</p>;

  if (style === "minimal")
    return (
      <div className="nt nt-minimal">
        <label className="nt-field">
          <svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="7" cy="7" r="4.5" /><path d="m10.5 10.5 3 3" /></svg>
          <input placeholder="Search Google or type an address" aria-label="Search or address"
            onKeyDown={(e) => { if (e.key === "Enter" && e.currentTarget.value.trim()) onGo(e.currentTarget.value.trim()); }} />
        </label>
        {sites.length > 0 && <div className="nt-sites">{sites.map(site)}</div>}
        {note}
      </div>
    );

  const secs = rows ? dailySeconds(rows, days) : [];
  const max = Math.max(...secs, 1);
  const y = (v: number) => 1 - (v / max) * 0.9;
  const today = new Date(`${days[6]}T12:00`).toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" });
  return (
    <div className="nt nt-glance">
      <div className="nt-head">
        <h2>{today}</h2>
        {rows && <span>{duration((secs[6] ?? 0) / 60)} browsing today</span>}
      </div>
      {rows && (secs.some((s) => s > 0) ? (
        <>
          <svg className="nt-graph" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-label="Browsing time, last 7 days">
            <path d={areaPath(secs, W, H, y)} className="nt-area" />
            <path d={linePath(secs, W, H, y)} className="nt-line" vectorEffect="non-scaling-stroke" />
          </svg>
          <div className="nt-days">
            {days.map((d, i) => <span key={d}>{i === 6 ? "Today" : WEEK[new Date(`${d}T12:00`).getDay()]}</span>)}
          </div>
        </>
      ) : <p className="nt-note">No browsing yet this week.</p>)}
      {note}
      {sites.length > 0 && (
        <>
          <h3 className="nt-label">Top sites</h3>
          <div className="nt-sites">{sites.map(site)}</div>
        </>
      )}
    </div>
  );
}
