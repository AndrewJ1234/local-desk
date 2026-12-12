import { useState } from "react";
import * as api from "../lib/api";
import { openInBrowser } from "../browser/open";
import { Card, useRefresh } from "./Card";
import { age } from "./cards";

type Group = api.NewsGroup;
const GROUPS: [Group, string][] = [
  ["markets", "Markets"],
  ["finance", "Finance"],
  ["tech", "Tech"],
  ["ai", "AI"],
  ["science", "Science"],
  ["world", "World"],
];

function savedGroup(): Group {
  try {
    const saved = localStorage.getItem("todayNews");
    return GROUPS.find(([g]) => g === saved)?.[0] ?? "markets";
  } catch {
    return "markets";
  }
}

export function NewsCard() {
  const [group, setGroup] = useState<Group>(savedGroup);
  // Last good headlines per group, so a failed load never blanks the card.
  const [lists, setLists] = useState<Partial<Record<Group, api.Headline[]>>>({});
  const [updated, setUpdated] = useState<Date | null>(null);
  const [failed, setFailed] = useState(false);
  const [all, setAll] = useState(false);

  const load = (g: Group) =>
    api.todayNews(g).then(
      (h) => {
        setLists((l) => ({ ...l, [g]: h.slice(0, 5) }));
        setUpdated(new Date());
        setFailed(false);
      },
      () => setFailed(true),
    );
  useRefresh(() => void load(group), 30 * 60_000);

  const choose = (g: Group) => {
    setGroup(g);
    setAll(false);
    try {
      localStorage.setItem("todayNews", g);
    } catch {
      // not saved; the switch still works
    }
    void load(g);
  };

  const rows = lists[group];
  const now = Date.now();
  const switcher = (
    <span className="today-tabs" role="group" aria-label="News group">
      {GROUPS.map(([g, label]) => (
        <button key={g} aria-pressed={group === g} onClick={() => choose(g)}>
          {label}
        </button>
      ))}
    </span>
  );

  return (
    <Card title={switcher}>
      {rows?.length ? (
        (all ? rows : rows.slice(0, 3)).map((h, i) => (
          <li key={`${h.link}-${i}`} className="card-pick news-row" title={h.title} onClick={() => openInBrowser(h.link)}>
            <span className="news-title">{h.title}</span>
            <span className="news-src">{[h.source, age(h.published, now)].filter(Boolean).join(" · ")}</span>
          </li>
        ))
      ) : (
        <li className="card-faint">{failed ? "Can't reach the news right now." : rows ? "No headlines." : "Loading…"}</li>
      )}
      {(updated || (!all && rows && rows.length > 3)) && (
        <li className="news-foot">
          {!all && rows && rows.length > 3 && (
            <button className="card-link" onClick={() => setAll(true)}>
              {rows.length - 3} more
            </button>
          )}
          {updated && <span className="card-faint news-updated">updated {updated.getHours()}:{String(updated.getMinutes()).padStart(2, "0")}</span>}
        </li>
      )}
    </Card>
  );
}
