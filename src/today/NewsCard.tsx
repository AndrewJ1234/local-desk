import { useState } from "react";
import * as api from "../lib/api";
import { openInBrowser } from "../browser/open";
import { Card, useRefresh, type CardVariant } from "./Card";
import { age } from "./cards";

type Group = "markets" | "tech";
const GROUPS: [Group, string][] = [["markets", "Markets"], ["tech", "Tech"]];

function savedGroup(): Group {
  try {
    return localStorage.getItem("todayNews") === "tech" ? "tech" : "markets";
  } catch {
    return "markets";
  }
}

export function NewsCard({ variant }: { variant: CardVariant }) {
  const [group, setGroup] = useState<Group>(savedGroup);
  // Last good headlines per group, so a failed load never blanks the card.
  const [lists, setLists] = useState<Partial<Record<Group, api.Headline[]>>>({});
  const [updated, setUpdated] = useState<Date | null>(null);
  const [failed, setFailed] = useState(false);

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
    <span className="segmented" role="group" aria-label="News group">
      {GROUPS.map(([g, label]) => (
        <button key={g} aria-pressed={group === g} onClick={() => choose(g)}>
          {label}
        </button>
      ))}
    </span>
  );

  return (
    <Card variant={variant} title={switcher} meta={updated ? `updated ${updated.getHours()}:${String(updated.getMinutes()).padStart(2, "0")}` : undefined}>
      {rows?.length ? (
        rows.map((h, i) => (
          <li key={`${h.link}-${i}`} className="card-pick" title={h.title} onClick={() => openInBrowser(h.link)}>
            <span className="card-grow card-ellipsis">{h.title}</span>
            <span className="card-src">{[h.source, age(h.published, now)].filter(Boolean).join(" · ")}</span>
          </li>
        ))
      ) : (
        <li className="card-faint">{failed ? "Can't reach the news right now." : rows ? "No headlines." : "Loading…"}</li>
      )}
    </Card>
  );
}
