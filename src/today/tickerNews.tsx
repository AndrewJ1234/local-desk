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

export type Summary = { text: string; error?: boolean };
type Ask = (ticker: string, pct: number | null) => Promise<string>;

/**
 * Asks for each ticker in turn (the model runs one at a time anyway) and stops when `stale()`.
 * The first error is shown once, on its row, and ends the turn: Ollama off would fail every row.
 */
export async function summarizeInTurn(
  rows: { ticker: string; pct: number | null }[],
  ask: Ask,
  put: (ticker: string, s: Summary) => void,
  stale: () => boolean,
) {
  for (const r of rows) {
    if (stale()) return;
    try {
      const text = await ask(r.ticker, r.pct);
      if (!stale()) put(r.ticker, { text });
    } catch (e) {
      if (!stale()) put(r.ticker, { text: String(e), error: true });
      return;
    }
  }
}

/** Local-AI line per held ticker, filled in as each one is ready. */
export function useTickerSummaries(rows: { ticker: string; pct: number | null }[]): Record<string, Summary> {
  const key = rows.map((r) => `${r.ticker}:${r.pct?.toFixed(1) ?? ""}`).join(",");
  const [sums, setSums] = useState<Record<string, Summary>>({});
  useEffect(() => {
    let stale = false;
    const list = key ? key.split(",").map((k) => k.split(":")) : [];
    void summarizeInTurn(
      list.map(([ticker, pct]) => ({ ticker, pct: pct === "" ? null : Number(pct) })),
      api.tickerSummary,
      (t, s) => setSums((m) => ({ ...m, [t]: s })),
      () => stale,
    );
    return () => {
      stale = true;
    };
  }, [key]);
  return sums;
}

/** The AI line: muted, with an "AI" mark; an error shows as faint text with no mark. */
export function SummaryLine({ s, sources, onClick }: { s: Summary; sources?: api.Headline[]; onClick?: () => void }) {
  if (s.error) return <li className="card-faint summary-line">{s.text}</li>;
  return (
    <li
      className={onClick ? "card-pick summary-line" : "summary-line"}
      title={sources?.length ? `From: ${sources.map((h) => h.title).join(" · ")}` : s.text}
      onClick={onClick}
    >
      <span className="ai-mark">AI</span>
      <span className="card-grow">{s.text}</span>
    </li>
  );
}
