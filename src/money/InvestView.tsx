// Investing (step 5, part 2): say trades, see total value, gain, and each stock (approved prototype).
import { type ReactNode, useCallback, useEffect, useMemo, useState } from "react";
import * as api from "../lib/api";
import type { InvestData } from "../lib/api";
import { iso } from "../habits/stats";
import { formatCents } from "./parse";
import { parseTrades } from "./trades";
import { holdings } from "./holdings";
import { HeadlineLines, SummaryLine, useTickerNews, useTickerSummaries } from "../today/tickerNews";
import { heldStocks } from "../today/cards";

const signed = (c: number) => (c > 0 ? "+" : c < 0 ? "−" : "") + formatCents(Math.abs(c));
const when = (at: string) => {
  const [d, t] = at.split(" ");
  const [y, m, dd] = d.split("-").map(Number);
  const [h, mi] = t.split(":").map(Number);
  return new Date(y, m - 1, dd, h, mi).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
};
const clock = (fetchedAt: string) => when(fetchedAt.slice(0, 16)).split(", ").pop();

export function InvestView(props: { active: boolean; tabs: ReactNode }) {
  const [data, setData] = useState<InvestData>({ trades: [], prices: [] });
  const [accounts, setAccounts] = useState<string[]>([]);
  const [text, setText] = useState("");
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [fetching, setFetching] = useState(false);

  const load = useCallback(async () => {
    try {
      const today = iso(new Date());
      const [d, m] = await Promise.all([api.investData(), api.moneyData(today, today)]);
      setData(d);
      setAccounts(m.accounts);
      setError(null);
    } catch (e) {
      setError(String(e));
    }
  }, []);

  const refresh = useCallback(async () => {
    setFetching(true);
    try {
      const prices = await api.investRefresh();
      setData((d) => ({ ...d, prices }));
    } catch (e) {
      setError(String(e));
    } finally {
      setFetching(false);
    }
  }, []);

  useEffect(() => {
    if (!props.active) return;
    void load().then(refresh);
  }, [props.active, load, refresh]);

  const priceOf = useMemo(() => Object.fromEntries(data.prices.map((p) => [p.ticker, p.cents])), [data.prices]);
  const h = holdings(data.trades, priceOf);
  const held = h.rows.map((r) => r.ticker);
  const heldNow = h.rows.filter((r) => r.shares > 0).map((r) => r.ticker);
  const news = useTickerNews(heldNow, data.prices);
  // Every held stock gets a line; the % change is null when it has no price yet.
  // (The hook re-runs only when tickers or % changes do.)
  const pctOf = Object.fromEntries(heldStocks(data.trades, data.prices).map((r) => [r.ticker, r.pct]));
  const sums = useTickerSummaries([...heldNow].sort().map((t) => ({ ticker: t, pct: pctOf[t] ?? null })));
  const drafts = parseTrades(text, accounts, held, new Date());
  const missing = (d: (typeof drafts)[number]) =>
    [!d.kind && "bought or sold", !d.shares && "shares", !d.ticker && "stock", !d.priceCents && "price"].filter(
      Boolean,
    );
  const ready = drafts.length > 0 && drafts.every((d) => missing(d).length === 0);
  const heldPrices = data.prices.filter((p) => h.rows.some((r) => r.ticker === p.ticker && r.shares > 0));
  const newest = heldPrices
    .map((p) => p.fetched_at)
    .sort()
    .pop();

  const save = async () => {
    if (!ready) return;
    try {
      await api.investAdd(
        drafts.map((d) => ({
          at: d.at,
          kind: d.kind!,
          ticker: d.ticker,
          shares_e4: Math.round(d.shares * 1e4),
          price_cents: d.priceCents,
          account: d.account,
        })),
      );
      setText("");
      await load();
      await refresh();
    } catch (e) {
      setError(String(e));
    }
  };

  const remove = async (id: number) => {
    try {
      await api.investDelete(id);
      await load();
    } catch (e) {
      setError(String(e));
    }
  };

  const toggle = (t: string) =>
    setOpen((o) => {
      const n = new Set(o);
      if (!n.delete(t)) n.add(t);
      return n;
    });

  return (
    <>
      <header className="habits-header">
        {props.tabs}
      </header>
      {error && <p className="habits-error">{error}</p>}

      <div className="money-total">
        <span className="money-big">{formatCents(h.totalCents)}</span>
      </div>
      <p className={h.gainCents >= 0 ? "invest-gain up" : "invest-gain needs"}>
        {signed(h.gainCents)} ({h.gainPct.toFixed(1)}%) <span>all time, sold shares included</span>
      </p>

      <div className="habits-label">
        Log a trade
        <span className="habits-note">
          {fetching
            ? "Getting prices…"
            : h.missingPrices.length
              ? `No price yet for ${h.missingPrices.join(", ")}`
              : newest
                ? `Prices at ${clock(newest)}, up to 15 min old`
                : ""}
        </span>
      </div>
      <div className="habits-card money-entry">
        <input
          value={text}
          placeholder="Bought 3 Apple at 190 on Robinhood · click here, double-tap right ⌥, say it"
          aria-label="Trades to log"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") void save();
            if (e.key === "Escape") setText("");
          }}
        />
        {drafts.length > 0 && (
          <ul className="money-drafts">
            {drafts.map((d, i) => (
              <li key={i}>
                <span className="invest-when">{when(d.at)}</span>
                <span className="money-item">
                  {d.kind === "sell" ? "Sold" : d.kind ? "Bought" : "?"} {d.shares || "?"} {d.ticker || "?"} at{" "}
                  {d.priceCents ? formatCents(d.priceCents) : "?"}
                </span>
                <span className="habits-note">{d.account}</span>
              </li>
            ))}
            <li className="money-hint">
              {ready ? (
                "Return saves."
              ) : (
                <span className="needs">Needs: {[...new Set(drafts.flatMap(missing))].join(", ")}.</span>
              )}
            </li>
          </ul>
        )}
      </div>

      <div className="habits-label">
        Holdings <span className="habits-note">click a stock for its trades</span>
      </div>
      {h.rows.length === 0 ? (
        <p className="habits-focus">No trades yet.</p>
      ) : (
        <ul className="habits-card invest-list">
          {h.rows.map((r) => (
            <li key={r.ticker} className={open.has(r.ticker) ? "invest-stock open" : "invest-stock"}>
              <button className="invest-row" aria-expanded={open.has(r.ticker)} onClick={() => toggle(r.ticker)}>
                <span className="invest-chev">›</span>
                <span className="invest-ticker">{r.ticker}</span>
                <span className="invest-num">
                  {+r.shares.toFixed(4)} sh
                  <small>{priceOf[r.ticker] !== undefined ? formatCents(priceOf[r.ticker]) : "—"}</small>
                </span>
                <span className="invest-num">
                  {r.valueCents === null ? "—" : formatCents(r.valueCents)}
                  <small className={r.gainCents >= 0 ? "up" : "needs"}>{signed(r.gainCents)}</small>
                </span>
              </button>
              {r.shares > 0 && (news[r.ticker]?.length > 0 || sums[r.ticker]?.text) && (
                <ul className="invest-news">
                  {sums[r.ticker]?.text && <SummaryLine s={sums[r.ticker]} />}
                  <HeadlineLines items={(news[r.ticker] ?? []).slice(0, 3)} />
                </ul>
              )}
              {open.has(r.ticker) && (
                <ul className="invest-trades">
                  {r.trades.map((t) => (
                    <li key={t.id} className="money-row">
                      <span className="invest-when">{when(t.at)}</span>
                      <span className="invest-kind">{t.kind === "buy" ? "Bought" : "Sold"}</span>
                      <span>
                        {t.shares_e4 / 1e4} at {formatCents(t.price_cents)}
                      </span>
                      <span className="habits-note invest-acct">{t.account}</span>
                      <span className="invest-num">{formatCents(Math.round((t.shares_e4 * t.price_cents) / 1e4))}</span>
                      <button
                        className="money-delete"
                        aria-label={`Delete ${t.ticker} trade`}
                        onClick={() => void remove(t.id)}
                      >
                        Delete
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
