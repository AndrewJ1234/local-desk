import { Fragment, useMemo, useState } from "react";
import * as api from "../lib/api";
import { Card, useRefresh, type CardVariant } from "./Card";
import { heldStocks, marketClosed } from "./cards";
import { HeadlineLines, SummaryLine, useTickerNews, useTickerSummaries } from "./tickerNews";
import { openInBrowser } from "../browser/open";

const dollars = (c: number) => `$${(c / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function StocksCard({ variant }: { variant: CardVariant }) {
  const [data, setData] = useState<api.InvestData | null>(null);

  // Show what is stored first, then refresh (Rust limits requests per ticker).
  useRefresh(() => {
    void api
      .investData()
      .then(setData)
      .then(() => api.investRefresh())
      .then(() => api.investData())
      .then(setData)
      .catch(() => {}); // keep the last data
  }, 30 * 60_000);

  const rows = useMemo(() => (data ? heldStocks(data.trades, data.prices) : []), [data]);
  const news = useTickerNews(rows.map((r) => r.ticker), data?.prices);
  const sums = useTickerSummaries(rows);
  const latest = data?.prices.reduce((m, p) => (p.fetched_at > m ? p.fetched_at : m), "") ?? "";
  const meta = !rows.length ? undefined : marketClosed(new Date()) ? "at close" : latest.slice(11, 16).replace(/^0/, "");

  return (
    <Card variant={variant} title="Stocks" meta={meta}>
      {rows.length ? (
        rows.map((r) => (
          <Fragment key={r.ticker}>
          <li>
            <span className="card-grow">{r.ticker}</span>
            <span className="card-num">{dollars(r.cents)}</span>
            {r.pct !== null && (
              <span className={`card-num card-pct ${r.pct >= 0 ? "up" : "down"}`}>
                {r.pct >= 0 ? "+" : "−"}
                {Math.abs(r.pct).toFixed(1)}%
              </span>
            )}
          </li>
          {sums[r.ticker]?.text && !sums[r.ticker].error ? (
            // The AI line takes the headline's place; a click still opens the newest headline.
            <SummaryLine s={sums[r.ticker]} sources={news[r.ticker]} onClick={() => news[r.ticker]?.[0] && openInBrowser(news[r.ticker][0].link)} />
          ) : (
            news[r.ticker]?.length > 0 && <HeadlineLines items={news[r.ticker].slice(0, 1)} />
          )}
          {sums[r.ticker]?.error && <SummaryLine s={sums[r.ticker]} />}
          </Fragment>
        ))
      ) : (
        <li className="card-faint">No stocks yet. Add them in Finance.</li>
      )}
    </Card>
  );
}
