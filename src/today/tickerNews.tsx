// Newest headlines per held stock, shared by Finance → Investing and the Today stocks card.
import { useEffect, useState } from "react";
import * as api from "../lib/api";
import { openInBrowser } from "../browser/open";
import { age } from "./cards";

/** Distinct tickers, sorted, joined: the same stocks in any order give the same key. */
export const tickerKey = (tickers: string[]) => [...new Set(tickers)].sort().join(",");

/** Headlines by ticker. Calls Rust once per ticker set (and when `reload` changes); a stale reply is ignored; an error gives {}. */
export function useTickerNews(tickers: string[], reload?: unknown): Record<string, api.Headline[]> {
  const key = tickerKey(tickers);
  const [news, setNews] = useState<Record<string, api.Headline[]>>({});
  useEffect(() => {
    if (!key) {
      setNews({});
      return;
    }
    let stale = false;
    api.tickerNews(key.split(",")).then(
      (n) => !stale && setNews(n),
      () => !stale && setNews({}),
    );
    return () => {
      stale = true;
    };
  }, [key, reload]);
  return news;
}

/** One line per headline: title (ellipsis) · site · age. Renders <li>s. */
export function HeadlineLines({ items }: { items: api.Headline[] }) {
  const now = Date.now();
  return (
    <>
      {items.map((h, i) => (
        <li key={`${h.link}-${i}`} className="card-pick news-line" title={h.title} onClick={() => openInBrowser(h.link)}>
          <span className="card-grow card-ellipsis">{h.title}</span>
          <span className="card-src">{[h.source, age(h.published, now)].filter(Boolean).join(" · ")}</span>
        </li>
      ))}
    </>
  );
}
