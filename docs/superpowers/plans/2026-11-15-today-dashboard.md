# Today Dashboard Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Weather, stocks with today's change, markets/tech headlines and today's habits as cards on the Today page (layout B).

**Architecture:** Rust fetches public data in `src-tauri/src/markets/` (prices already; new `weather.rs`, `news.rs`), keeps weather/news in memory for 30 min, and exposes main-window commands. The UI adds one component per card in `src/today/` and a two-column layout in `Today.tsx`.

**Tech Stack:** Tauri 2, Rust (`ureq`, `serde_json`, new `quick-xml`), React/TS, vitest.

**Spec:** `docs/superpowers/specs/2026-11-15-today-dashboard-design.md`

## Global Constraints
- Network code only in `src-tauri/src/markets/{prices,weather,news}.rs`; each with fixed URL prefixes enforced by `tests/privacy_config.rs`.
- Requests: weather = typed city name (geocoding) or coordinates rounded to 1 decimal; news = fixed feed URL only; no redirects; 10 s timeout; body size limit.
- Commands granted to the main window only (`capabilities/main.json` + `privacy_config.rs` list + `build.rs`).
- Each commit < 5 files and type-checks alone (`npx tsc --noEmit -p .`, `cargo build`). Conventional commits with the Co-Authored-By line.
- UI: neutral greys, accent blue only for done habit dots, `--ok` / `--danger-text` only for stock change, no icons/emoji in cards, plain-text headlines.

## Review Focus
1. Offline / feed down: card keeps last data or shows one faint line; the other cards still render.
2. City with no matches or odd text (emoji, 200 chars): clear message, no request for invalid text.
3. A feed with a `javascript:` or relative link: dropped, never opened.
4. No holdings / price without previous close: card says so / shows price only.
5. Old money.sqlite (version 2) opens and keeps its prices after the migration.

---

### Task 1: Previous close for stocks

**Files:** Modify `src-tauri/src/markets/prices.rs`, `src-tauri/src/money/db.rs`, `src-tauri/src/money/mod.rs`, `src/lib/api.ts`

**Interfaces — Produces:** `prices::parse_chart(body) -> Option<(i64, Option<i64>)>` (cents, previous-close cents); `prices::fetch(ticker) -> Result<(i64, Option<i64>), String>`; `Price { ticker, cents, prev_cents: Option<i64>, fetched_at }`; TS `Price.prev_cents: number | null`.

- [ ] Test `parse_chart` reads `meta.chartPreviousClose` (`{"regularMarketPrice":101.5,"chartPreviousClose":100}` → `Some((10150, Some(10000)))`; missing → `None` for prev).
- [ ] Test `old_v2_db_gains_prev_close`: a v2 file with a price row opens, the row survives with `prev_cents == None`, `user_version == 3`.
- [ ] Implement: `SCHEMA_V3 = "ALTER TABLE prices ADD COLUMN prev_cents INTEGER; PRAGMA user_version = 3;"`, read/write the column, `invest_refresh` stores it.
- [ ] `cargo test --lib markets money` and `npx tsc --noEmit -p .` pass; commit.

### Task 2: Weather in Rust + rule change

**Files:** Create `src-tauri/src/markets/weather.rs`; modify `markets/mod.rs`, `settings.rs`, `lib.rs`, `build.rs`, `capabilities/main.json`, `tests/privacy_config.rs`, `CLAUDE.md`, vision §6 (split into commits of < 5 files).

**Interfaces — Produces:**
- `City { label: String, lat: f64, lon: f64 }` (serde), `Settings.weather_city: Option<City>`.
- `Weather { city: String, temp_f: i32, condition: String, high_f: i32, low_f: i32, rain: Option<String>, fetched_at: String }`.
- Pure: `round1(x) -> f64`, `valid_city_text(s) -> bool` (1–80 chars trimmed, no control chars), `geocode_url(name) -> Option<String>`, `forecast_url(&City) -> String`, `parse_cities(body) -> Vec<City>` (≤ 5, label "Name, Admin1, CC", coords rounded), `parse_forecast(body, city, now_hour: u32) -> Option<Weather>`, `wmo_words(code) -> &'static str`.
- Commands: `weather_find_city(name) -> Vec<City>`, `weather_set_city(city: City)`, `today_weather() -> Option<Weather>` (None if no city; cached 30 min in `TodayState`; on fetch error returns the cached value or Err).
- Hosts: `https://geocoding-api.open-meteo.com/v1/search`, `https://api.open-meteo.com/v1/forecast`.

- [ ] Tests: `round1(40.6782) == 40.7`; `valid_city_text` rejects "", 81 chars, "\n"; `geocode_url` percent-encodes and returns None for invalid; `forecast_url` has `latitude=40.7&longitude=-74`, `temperature_unit=fahrenheit`, `forecast_days=1`; `parse_cities` on a saved sample; `parse_forecast` sample → temp/high/low rounded, `rain == Some("Rain after 6 pm")` when hour 18 is the first ≥ 50 % at/after `now_hour`, `None` when none; `wmo_words(2) == "Partly cloudy"`, unknown → "".
- [ ] Privacy test: `HTTP_MODULES` entries become `&[&str]` prefix lists; add weather.rs with its two prefixes.
- [ ] Implement; wire commands, permissions, capability; rule text per spec §6.
- [ ] `cargo test` passes; commit in groups.

### Task 3: News in Rust

**Files:** Create `src-tauri/src/markets/news.rs`, `src-tauri/tests/fixtures/` not needed (inline samples); modify `Cargo.toml`/`Cargo.lock` (`quick-xml`), `markets/mod.rs`, `lib.rs`, `build.rs`, `capabilities/main.json`, `tests/privacy_config.rs`.

**Interfaces — Produces:** `Headline { title, link, source, published: Option<i64> /* unix s */ }`; `parse_feed(xml, source) -> Vec<Headline>` (RSS `item` + Atom `entry`; http(s) links only; titles trimmed, entities decoded); `merge(Vec<Vec<Headline>>, n) -> Vec<Headline>` newest first, undated last; `FEEDS: &[(group, source, url)]`; command `today_news(group: String) -> Vec<Headline>` (group `"markets"|"tech"` else Err; cached 30 min per group; failing feeds skipped).

- [ ] Tests: RSS sample with 2 items → 2 headlines with `published` from RFC 2822; Atom sample with `<link href>` → 1 headline; `javascript:` and relative links dropped; `merge` order and cap 5; unknown group → Err.
- [ ] Privacy test gains news.rs with the exact feed URLs.
- [ ] Confirm feed URLs answer 200 without redirect (needs network; if offline, note in PR as unverified).
- [ ] `cargo test` passes; commit.

### Task 4: Today cards and layout

**Files:** Create `src/today/WeatherCard.tsx`, `StocksCard.tsx`, `NewsCard.tsx`, `HabitsTodayCard.tsx`, `src/today/cards.ts` (+ `cards.test.ts`), `src/browser/open.ts`; modify `Today.tsx`, `styles.css`, `lib/api.ts`, `lib/events.ts`, `BrowserView.tsx`.

**Interfaces — Consumes:** Tasks 1–3 commands. **Produces:** `openInBrowser(url: string)` (sets pending URL, switches to the Browser workspace, emits `"browser-open"`); `takePendingUrl(): string | null`; pure helpers in `cards.ts`: `changePct(cents, prev) -> number | null`, `age(publishedSec, nowMs) -> string` ("1h", "25m", "2d"), `heldStocks(trades, prices) -> {ticker, cents, pct}[]` (shares > 0, sorted by ticker).

- [ ] Tests (`cards.test.ts`): `changePct(10150, 10000) === 1.5`, null prev → null; `age` buckets; `heldStocks` drops sold-out tickers; habits-today count uses `markedRow(..., "today")`.
- [ ] Implement cards (each loads its own data, shows last data on error, faint empty line), news switch remembered in `localStorage` key `todayNews`, layout B in compact view, groups in list view, `browser-open` handling in `BrowserView`.
- [ ] `npx vitest run`, `npx tsc --noEmit -p .` pass; commit in groups; owner hand check.
