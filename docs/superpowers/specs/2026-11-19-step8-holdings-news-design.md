# Step 8 (part 1) — Why My Stocks Moved: Headlines per Holding

**Date:** 2026-11-19
**Conforms to:** `2026-11-05-vision-design.md` §8.8 (markets) and §6 invariants 2–3 (network calls in Rust only; outbound requests carry public inputs only — here, tickers).
**Builds on:** step 5 investing (Yahoo prices, holdings), the Today dashboard (stocks and news cards).

## 1. Intent
The owner wants to "check my holdings and see why stocks moved today". Holdings and today's change already exist (Finance → Investing, the Today stocks card). What is missing is the **why**. Owner decision (2026-11-19): approach **A** — the newest headlines for each held stock, **no AI**; shown in **both** Finance → Investing and the Today stocks card. AI summaries (local or Grok) may come later on top of the same headlines.

## 2. Goals
1. **Headlines per held ticker** from Yahoo Finance's public per-ticker RSS feed: `https://feeds.finance.yahoo.com/rss/2.0/headline?s=<TICKER>&region=US&lang=en-US`. No key, no cost.
2. **Finance → Investing:** under each holding, its **3** newest headlines: title · site · age (e.g. "fool.com · 2h"). Click → opens in the Browser (new tab).
3. **Today stocks card:** the **1** newest headline under each stock, same format, same click.
4. **Site label:** the feed has no source name, so the label is the link's host without `www.` (e.g. `fool.com`).
5. **Cache:** 15 minutes per ticker, in memory only (public data, never saved), like Today's news.

## 3. Non-goals / anti-goals
- No AI, no sentiment, no X, no price history.
- Never send shares, amounts, gains, accounts or any holding detail — only ticker symbols (already sent to Yahoo for prices).
- No new dependency. Headlines are never stored on disk.

## 4. How it works
- `src-tauri/src/markets/news.rs` gains the per-ticker feed (reusing its fetch and `parse_feed`). The privacy test pins the new address prefix for this module.
- A ticker is checked before it goes into the address: 1–10 characters from `A–Z 0–9 . - ^ =` after upper-casing; anything else is refused.
- One command, `ticker_news(tickers: Vec<String>) -> Result<HashMap<String, Vec<Headline>>, String>`: at most 3 newest per ticker; a failed ticker gives an empty list (the others still load); at most 30 tickers per call. Granted to the main window only.
- The UI asks for the tickers of current holdings (shares > 0) only.

## 5. Tests
- Ticker check: `AAPL`, `brk.b` → `BRK.B`, `^GSPC` pass; `AAPL&x=1`, `a b`, `` (empty), 11 characters fail.
- Feed parse on a saved Yahoo sample: titles, links, published times, site label from the link host.
- Privacy test: `news.rs` names only its pinned feed addresses (the new per-ticker prefix added).
