# Today Dashboard: Weather, Stocks, News, Habits

**Date:** 2026-11-15
**Conforms to:** `2026-11-05-vision-design.md` §6 (privacy), with the rule change in §6 below (owner approved 2026-11-15). Extends the Today page from step 1 (`2026-11-05-step1-shell-terminal-design.md` §7).
**Approved layout:** option B in `.superpowers/brainstorm/21219-1794778760/content/today-layout.html` (owner: "option b", 2026-11-15).
**Builds on:** `feat/step6-browser` (headlines open in the Browser workspace), so this branch stacks on it.

## 1. Intent

The owner wants one morning glance: **weather, stocks, markets and tech news headlines, and today's habits**, on the Today page they already use. Owner decisions (2026-11-15):
- Content: weather, stocks, news headlines, habits for today.
- News: **markets and tech**.
- Weather: sending **a city** to the weather service is OK.
- Build: **add cards to the Today page** (no new workspace, no sidebar widgets).
- Layout: **option B, two columns.** Left = your day (capture box, habits today, captured today, notes touched). Right = the outside world (weather, stocks, news).
- Rule change for weather and news requests: OK (see §6).

Done when the owner opens Today and, without clicking anything, sees the weather for their city, their stocks with today's change, five markets headlines (with a switch to tech), and today's habits, and can mark a habit or open a headline in the Browser in one click.

## 2. Goals, non-goals, anti-goals

**Goals**
1. **Habits today** card: each marked habit with one dot for today (click marks it, same as the Habits Today view) and "N of M" in the card title. Weekly habits show a faint "weekly" label. Screen-time habits are not shown. *(Assistant's call: they have no dot to mark; Habits has the detail.)*
2. **Weather** card: the city name, the temperature now, the condition in words ("Partly cloudy"), today's high and low, and one rain line when rain is likely today ("Rain after 6 pm"). Fahrenheit. *(Assistant's call: US owner; a °C switch is a non-goal.)*
3. **Stocks** card: each stock the owner holds (from Finance → Investing), its price, and its change since the previous close in percent, green up / red down. Title shows "at close" when the market is closed, else the time of the price. *(Assistant's call: holdings only; a separate watchlist is a non-goal.)*
4. **News** card: a **Markets | Tech** switch (remembers the last choice) and five newest headlines from fixed feeds. A click opens the story in the Browser workspace. The title shows when the feeds were last read.
5. The list view (the other Today view) shows the same cards as groups, in this order: capture, habits, captured, notes, weather, stocks, news.
6. Weather and news refresh when Today is shown and then every 30 minutes while it stays shown; Rust keeps the last answer for 30 minutes so switching back does not refetch. *(Assistant's call: no fetching while the owner is elsewhere.)* Stocks use the existing price refresh (at most once per 15 minutes per ticker).
7. When a source fails, the card keeps its last good data with its time; if there is none, one faint line ("Can't reach the weather right now."). The rest of Today keeps working.

**Non-goals (later)**
- Weather by GPS, hourly or 10-day forecast, °C switch, more than one city.
- A watchlist of stocks the owner does not hold; charts; Finnhub (still planned for later).
- Picking or adding news feeds; news about the owner's own stocks; AI summaries.
- Saving weather or news on disk. *(Assistant's call: memory only; they are fresh public data.)*

**Anti-goals**
- Any personal data in a request. Weather requests carry only city-level coordinates; the city search carries only the typed city name; news requests carry nothing but the fixed feed address.
- A request to an address that is not in the fixed list in code.
- The UI webview making a request itself. All fetching stays in Rust.
- A slow or broken outside source freezing Today or the app.

## 3. How it works

### Weather (new `src-tauri/src/markets/weather.rs` → see §6 for why under the network modules)
- Source: **Open-Meteo**, no key, no account.
- **City setup:** the weather card, with no city set, shows "Add your city" with a text field. The owner types a city; Rust calls `https://geocoding-api.open-meteo.com/v1/search?name=<city>&count=5`, the card lists up to five matches ("Brooklyn, New York, US"), the owner picks one. Rust saves the city label and the coordinates **rounded to 1 decimal place** (about 10 km) in `settings.json` (`weather_city: Option<{ label, lat, lon }>`). Clicking the city name on the card lets the owner change it.
- **Forecast:** `https://api.open-meteo.com/v1/forecast?latitude=<lat>&longitude=<lon>&current=temperature_2m,weather_code&daily=temperature_2m_max,temperature_2m_min&hourly=precipitation_probability&temperature_unit=fahrenheit&timezone=auto&forecast_days=1`.
- Rust turns the WMO `weather_code` into words (fixed table in code) and finds the first hour from now until midnight with rain chance ≥ 50% for the rain line (no line if none).
- Input checks in Rust: city text 1–80 chars, trimmed, no control characters; lat/lon finite and in range.

### News (new `src-tauri/src/markets/news.rs`)
- Fixed feeds (RSS or Atom), in code:
  - **Markets:** CNBC Markets, MarketWatch Top Stories.
  - **Tech:** The Verge, Ars Technica, Hacker News front page.
  - Added 2026-11-20 (owner request): **Finance:** CNBC Finance, NerdWallet. **World:** BBC World, NPR World. **Science:** ScienceDaily, Ars Technica Science. **AI:** The Verge AI, Ars Technica AI. Tab order: Markets, Finance, Tech, AI, Science, World.
  - The builder confirms each feed address works today and uses the final address (no redirects followed).
- Rust reads each feed (size limit, 10 s timeout), takes title, link and time, keeps only `http(s)` links, merges the feeds of one group, sorts newest first, and returns the first five with the source name and age ("CNBC · 1h").
- Parse with **`quick-xml`** (new dependency: widely used, small, no network code). RSS `<item>` and Atom `<entry>` are both handled.
- Headline text is shown as plain text, never as HTML.

### Stocks
- Reuse `markets/prices.rs` and the `prices` table. Change since previous close needs the previous close: `parse_chart` also reads `chart.result[0].meta.chartPreviousClose` and the price row stores it (money.sqlite schema version bump with a migration that adds a nullable column). Rows with no previous close show the price only.
- Today calls the existing refresh path; it does not add a second price fetcher.

### Habits today
- Reuse `markedRow(h, marks, "today", today)` and `api.habitMark` from the Habits module. No new Rust.

### Commands (main window only)
- `today_weather() -> Weather | null` (cached up to 30 min), `weather_find_city(name) -> City[]`, `weather_set_city(city)`.
- `today_news(group: "markets" | "tech") -> Headline[]` (cached up to 30 min per group).
- Fetches run off the main thread; a command never waits longer than the 10 s timeout.

### UI (`src/today/`)
- New small components, one per card, in `src/today/` (for example `WeatherCard.tsx`, `StocksCard.tsx`, `NewsCard.tsx`, `HabitsTodayCard.tsx`), used by both Today views. `Today.tsx` changes only its layout.
- Compact view: two columns as in option B (left ≈ 1.35, right ≈ 1). The "Coming later" row stays below.
- Follows the app look: neutral greys, accent blue only for done habit dots, green/red only for stock change, no icons or emoji in cards.
- Headline click: switch to the Browser workspace and load the link there. Browser phase 1 has one tab and no way for another page to open a link, so add one typed app event (`browser-open`, in `src/lib/events.ts`) that `BrowserView` listens to and loads in its tab through the same Rust navigate path as the address field (so `to_url` / `allowed_nav` still check it). When Browser tabs arrive (phase 2), this opens a new tab. *(Assistant's call.)*

## 4. Tests (evidence)
- Rust: weather URL builder rounds coordinates and only builds the two fixed addresses; city input checks; WMO code → words; rain line; feed parsing for RSS and Atom samples (saved sample files, no network in tests); non-http links dropped; newest-first merge; `chartPreviousClose` parse; money.sqlite migration keeps old prices.
- Privacy test (`tests/privacy_config.rs`): `HTTP_MODULES` gains `markets/weather.rs` and `markets/news.rs`, each with its exact allowed address prefixes (a module may now have several prefixes); a new address anywhere else fails the test.
- TS: habits-today count and dot toggling; news switch remembers the group; cards show last data when a fetch fails.
- Owner hand check in `pnpm tauri dev`.

## 5. Approaches considered
1. **Cards on the Today page** — picked by the owner. Today is already the dashboard; no new place to learn.
2. A separate Dashboard workspace — dropped: second page for the same idea, new key, against "keep it simple".
3. Sidebar widgets — dropped: too small for headlines; would show on every page.

Layout: option A (glance row on top) and option B (two columns) were shown; the owner picked **B**.

## 6. Rule change (owner approved 2026-11-15)
- Vision §6.2 today: "Only the browser pane and the markets module may make network requests." Change to: "Only the browser pane, the markets module, and the Today page's weather and news may make network requests. Weather requests carry a typed city name or city-level coordinates; news requests carry only fixed feed addresses."
- `CLAUDE.md` invariant 2 gets the same scoped exception; invariant 3's list of public inputs adds "city-level location (for weather)".
- Weather and news live in the `markets/` folder (the one place for public-data network code), so the network code stays in one small, isolated place.

## 7. Left to the builder
- Exact feed addresses (confirm live), card spacing and text sizes within the app's existing scale, the WMO word table, how the city-pick list looks (one line per match, the app's row style).
- Phase split for PRs (suggested: 1 stocks previous close; 2 weather; 3 news; 4 Today layout + habits card).
