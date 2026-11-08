# Step 5, part 2 — Investing: Say Each Trade, See What It Is Worth

**Date:** 2026-11-08
**Conforms to:** `2026-11-05-vision-design.md` (§6 privacy; §6.2 "only the browser pane and the markets module may make network requests"). Builds on part 1 (`2026-11-08-step5-spending-design.md`): same Finance workspace, same `money.sqlite`, same voice-or-type field.
**Approved prototype:** `.superpowers/brainstorm/38761-1794031493/content/investing-prototype.html` (owner: "it looks good", 2026-11-08).

## 1. Intent

Owner decisions (2026-11-08):
- Trades go in **by voice, the same as purchases**.
- First thing on screen: **total value and how much was gained or lost**, then a breakdown **per stock in shares**, and **when each buy and sell happened**.
- Prices come from **Yahoo Finance, no account**. Prices up to ~15 minutes old are fine (accepted with the recommendation).

Done when the owner says "bought 3 shares of Apple at 190 on Robinhood yesterday at 2pm", sees the preview row, presses Return, and the total, the gain, and the Apple row update with a current price.

## 2. Goals, non-goals, anti-goals

**Goals**
1. Log buys and sells by a typed or dictated sentence; preview before saving; delete a trade.
2. Top: total value now; gain or loss in dollars and percent, **all time, sold shares included**.
3. One row per stock: ticker, name, shares held, price now, value, gain or loss. Click a row for its trades: date and time, bought/sold, shares, price, account, amount.
4. Prices fetched in Rust from Yahoo when Investing opens, at most once per 15 minutes per ticker; the last good price is kept and shown with its time.

**Non-goals (later)**
- Dividends, splits, fees, cash balances, options, crypto. *(Assistant's call.)*
- Live prices, charts of value over time, news. (Markets module, later step.)
- Broker links or statement import (owner: no API links, no downloads).
- Tax lots (FIFO). Gain uses **average cost**. *(Assistant's call: simple, matches most broker apps' "average cost" view.)*

**Anti-goals**
- Any share count, price paid, account, or total leaving the Mac. A price request carries **one ticker symbol and nothing else**: no cookies, no account, no other tickers' data.
- A request built from free text. Only a ticker that passed validation goes into a URL; spoken company names are turned into tickers **on the Mac**, never searched online.
- Blocking or breaking the app when Yahoo is down or changes: trades and the last prices stay usable.

## 3. How it works

**Storage** (in `money/db.rs`, the only writer of `money.sqlite`; schema version 2 adds):
- `trades(id, at TEXT 'YYYY-MM-DD HH:MM', kind 'buy'|'sell', ticker, shares_e4 INTEGER, price_cents INTEGER, account)` — shares in 1/10,000ths so fractional shares work without floats.
- `prices(ticker PRIMARY KEY, cents, fetched_at)` — last good price per ticker.
- Rust checks each trade: ticker matches `^[A-Z][A-Z0-9.-]{0,9}$`; 0 < shares ≤ 10,000,000; 0 < price ≤ $1,000,000; time not in the future; **a sell may not take the shares held of that ticker below 0** (counted over all accounts, in time order).

**Prices** (`src-tauri/src/markets/prices.rs`, new, privacy-critical):
- `GET https://query1.finance.yahoo.com/v8/finance/chart/{TICKER}?range=1d&interval=1d`, read `chart.result[0].meta.regularMarketPrice`.
- Uses `ureq` (already a dependency). The privacy test that allows HTTP only in `dictation/model.rs` is widened to exactly two files: that one and `markets/prices.rs`. Host pinned to `query1.finance.yahoo.com`; 10-second timeout; generic user agent `big-app`.
- Runs off the main thread; a failed ticker keeps its old price; the view shows "Prices at 3:42 PM" or "No price yet" for a ticker never fetched.

**Commands (main window only):** `invest_data()` → trades + cached prices; `invest_add(trades)`; `invest_delete(id)`; `invest_refresh()` → fetches stale tickers held, returns new prices.

**Parser** (`src/money/trades.ts`, pure, tested) — same sentence splitting as purchases. Per trade: `bought|buy|sold|sell`; shares (number after the verb, "shares of" optional); stock (ticker, or a company name from a **local list** of about 50 common US stocks and ETFs, plus any ticker already held); price after "at"; account from the part 1 accounts list; day words as in part 1; time "at 2pm", "at 2:15 pm", else the time logged. Missing pieces are shown as "Needs: …" and block saving.

**Maths** (`src/money/holdings.ts`, pure, tested): per ticker in time order — buy adds shares and cost; sell removes shares at average cost and adds `shares × (sell price − average cost)` to realised gain. Value = shares × last price. Gain = value − remaining cost + realised. Percent = gain ÷ total ever paid for buys. A ticker with no price shows "—" and is left out of the total, with a note.

**View:** Finance gets a Spending | Investing switch at the top (as in the prototype). Investing follows the prototype: big total, blue gain / red loss, the field, the holdings card with rows that open.

**Smaller calls** *(assistant's, from the builder read-through)*
- A stock sold down to 0 shares stays at the bottom of the list with "0 sh", so its realised gain is still visible.
- Tickers are upper-cased before checking. `invest_refresh` runs when Investing opens and after a trade is saved.
- Risk: Yahoo's feed is unofficial and can change or refuse requests. Then prices go stale and the view says so; switching to a keyed source is a one-module change.
- **Owner decision (2026-11-08):** Yahoo for now, as a prototype source; build a Finnhub (free key, Keychain) source later.
