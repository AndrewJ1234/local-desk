# Weather: a week, several cities (2026-11-21)

Owner choices (2026-11-21): "Cell + week sheet" layout; one °F/°C switch.

## Look
- **Glance cell (Today)** stays small: the first city's temperature now, condition, today's high/low, rain line. Clicking the cell (or its city name) opens the sheet. No city yet → "Add a city" opens the sheet.
- **Weather sheet**: title, °F/°C switch, then one block per city: name, now temperature + condition, buttons "Move up" (the first city is the glance city) and "Remove". Under it a 7-day row: day name ("Today", then Fri, Sat…), a small condition glyph, high, low, and the day's rain chance when it is 30 % or more. At the bottom: city search (same as today's picker) to add a city. At most 8 cities.
- The unit switch is a view setting (localStorage `weatherUnit`, default °F); Rust always fetches °C.

## Rust (`markets/weather.rs`, privacy-critical: network)
- Settings: `weather_cities: Vec<City>` (max 8). The old `weather_city` is read once and moved into the list, never written again.
- `forecast_url`: same host and the same public inputs (coordinates rounded to 1 decimal); now `forecast_days=7`, Celsius, daily max/min/weather_code/precipitation_probability_max.
- `today_weather() -> Vec<CityWeather { city, now: Option<Weather> }>`: one request per city, in parallel, 30-min cache per city; a failed city keeps its cached answer, else `now: null`.
- `weather_set_cities(cities)` replaces `weather_set_city`: validates every city (label text, coordinates), rounds, drops duplicates, max 8.

## Privacy
- Same two hosts, same inputs (typed city name; city-level coordinates). No personal data. Nothing new is stored except the city list in settings.json (as before, one city).
