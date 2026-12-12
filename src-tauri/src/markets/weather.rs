//! Weather from Open-Meteo (spec 2026-11-15 today dashboard §3). Privacy-critical: network code.
//! A request carries a typed city name (geocoding) or city-level coordinates rounded to 1 decimal
//! (forecast) and nothing else. No key, no cookies, no account.
use crate::settings::save_settings;
use crate::state::AppState;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::State;

const GEOCODE: &str = "https://geocoding-api.open-meteo.com/v1/search";
const FORECAST: &str = "https://api.open-meteo.com/v1/forecast";
const MAX_BODY: u64 = 1 << 20;
const CACHE: Duration = Duration::from_secs(30 * 60);
pub const MAX_CITIES: usize = 8;
const DAYS: usize = 7;

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct City {
    pub label: String,
    pub lat: f64,
    pub lon: f64,
}

/// One forecast day. Temperatures in °C, 1 decimal; the UI converts to °F.
#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Day {
    /// `YYYY-MM-DD` in the city's own time.
    pub date: String,
    pub high_c: f64,
    pub low_c: f64,
    pub code: i64,
    pub condition: String,
    /// Highest hourly rain chance that day, in percent.
    pub rain_pct: Option<i64>,
    /// Highest "feels like" temperature, °C.
    pub feels_c: Option<f64>,
    /// Strongest wind, km/h.
    pub wind_kmh: Option<f64>,
    /// `HH:MM` in the city's own time.
    pub sunrise: Option<String>,
    pub sunset: Option<String>,
    /// The day's 24 hourly temperatures (°C) and rain chances (%); shorter if the answer was.
    pub hour_temps_c: Vec<Option<f64>>,
    pub hour_rain: Vec<Option<i64>>,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Weather {
    pub temp_c: f64,
    pub code: i64,
    pub condition: String,
    /// "Rain after 6 pm" when a later hour today has a 50 % or higher chance.
    pub rain: Option<String>,
    /// Today first, then the next days (up to 7).
    pub days: Vec<Day>,
    pub fetched_at: String,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct CityWeather {
    pub city: City,
    /// `None` when the forecast could not be fetched and nothing is cached.
    pub now: Option<Weather>,
}

/// Last answer per city, kept in memory only (public data, never saved).
#[derive(Default)]
pub struct TodayState {
    weather: Mutex<HashMap<String, (Instant, Weather)>>,
}

fn cache_key(c: &City) -> String {
    format!("{}|{}|{}", c.label, c.lat, c.lon)
}

pub fn round1(x: f64) -> f64 {
    (x * 10.0).round() / 10.0
}

/// 1–80 chars after trimming, no control characters.
pub fn valid_city_text(s: &str) -> bool {
    let n = s.trim().chars().count();
    (1..=80).contains(&n) && !s.chars().any(|c| c.is_control())
}

fn percent_encode(s: &str) -> String {
    s.bytes()
        .map(|b| match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'.' | b'_' | b'~' => {
                (b as char).to_string()
            }
            _ => format!("%{b:02X}"),
        })
        .collect()
}

pub fn geocode_url(name: &str) -> Option<String> {
    valid_city_text(name).then(|| format!("{GEOCODE}?name={}&count=5", percent_encode(name.trim())))
}

pub fn forecast_url(c: &City) -> String {
    format!(
        "{FORECAST}?latitude={}&longitude={}&current=temperature_2m,weather_code\
         &daily=temperature_2m_max,temperature_2m_min,weather_code,precipitation_probability_max,\
         apparent_temperature_max,wind_speed_10m_max,sunrise,sunset\
         &hourly=precipitation_probability,temperature_2m&timezone=auto&forecast_days={DAYS}",
        round1(c.lat),
        round1(c.lon)
    )
}

fn coords_ok(lat: f64, lon: f64) -> bool {
    lat.is_finite() && lon.is_finite() && lat.abs() <= 90.0 && lon.abs() <= 180.0
}

/// Up to five matches, labelled "Name, Admin1, CC" (missing parts skipped).
pub fn parse_cities(body: &str) -> Vec<City> {
    let v: serde_json::Value = serde_json::from_str(body).unwrap_or_default();
    let Some(results) = v["results"].as_array() else {
        return vec![];
    };
    results
        .iter()
        .filter_map(|r| {
            let (lat, lon) = (r["latitude"].as_f64()?, r["longitude"].as_f64()?);
            if !coords_ok(lat, lon) {
                return None;
            }
            let parts: Vec<&str> = ["name", "admin1", "country_code"]
                .iter()
                .filter_map(|k| r[k].as_str().filter(|s| !s.is_empty()))
                .collect();
            (!parts.is_empty()).then(|| City {
                label: parts.join(", "),
                lat: round1(lat),
                lon: round1(lon),
            })
        })
        .take(5)
        .collect()
}

pub fn wmo_words(code: i64) -> &'static str {
    match code {
        0 => "Clear",
        1 => "Mostly clear",
        2 => "Partly cloudy",
        3 => "Overcast",
        45 | 48 => "Fog",
        51 | 53 | 55 => "Drizzle",
        56 | 57 => "Freezing drizzle",
        61 | 63 | 65 => "Rain",
        66 | 67 => "Freezing rain",
        71 | 73 | 75 | 77 => "Snow",
        80..=82 => "Rain showers",
        85 | 86 => "Snow showers",
        95 => "Thunderstorm",
        96 | 99 => "Thunderstorm with hail",
        _ => "",
    }
}

fn hour_words(h: usize) -> String {
    let (n, ap) = match h {
        0 => (12, "am"),
        1..=11 => (h, "am"),
        12 => (12, "pm"),
        _ => (h - 12, "pm"),
    };
    format!("{n} {ap}")
}

/// `fetched_at` is left empty; the command stamps it.
pub fn parse_forecast(body: &str) -> Option<Weather> {
    let v: serde_json::Value = serde_json::from_str(body).ok()?;
    // The hour now in the city ("2026-11-15T16:45", timezone=auto), not on this Mac:
    // the hourly array is in city time too.
    let now_hour: usize = v["current"]["time"].as_str()?.get(11..13)?.parse().ok()?;
    let temp = |x: &serde_json::Value| x.as_f64().filter(|t| t.is_finite()).map(round1);
    let probs = v["hourly"]["precipitation_probability"].as_array();
    // The first 24 hourly values are today: index == hour of the day.
    let rain = probs.and_then(|p| {
        p.iter()
            .take(24)
            .enumerate()
            .skip(now_hour)
            .find(|(_, x)| x.as_f64().is_some_and(|x| x >= 50.0))
            .map(|(h, _)| format!("Rain after {}", hour_words(h)))
    });
    let hour_temps = v["hourly"]["temperature_2m"].as_array();
    // Day `i` owns hourly values 24*i .. 24*i+24.
    let day_hours = |a: Option<&Vec<serde_json::Value>>, i: usize| -> Vec<serde_json::Value> {
        a.map(|a| a.iter().skip(24 * i).take(24).cloned().collect()).unwrap_or_default()
    };
    // "2026-11-15T07:16" -> "07:16"
    let clock = |x: &serde_json::Value| x.as_str().and_then(|s| s.get(11..16)).map(str::to_string);
    let d = &v["daily"];
    let days: Vec<Day> = d["time"]
        .as_array()?
        .iter()
        .enumerate()
        .map_while(|(i, date)| {
            let code = d["weather_code"][i].as_i64()?;
            Some(Day {
                date: date.as_str()?.to_string(),
                high_c: temp(&d["temperature_2m_max"][i])?,
                low_c: temp(&d["temperature_2m_min"][i])?,
                code,
                condition: wmo_words(code).to_string(),
                rain_pct: d["precipitation_probability_max"][i]
                    .as_f64()
                    .map(|x| x.round() as i64),
                feels_c: temp(&d["apparent_temperature_max"][i]),
                wind_kmh: temp(&d["wind_speed_10m_max"][i]),
                sunrise: clock(&d["sunrise"][i]),
                sunset: clock(&d["sunset"][i]),
                hour_temps_c: day_hours(hour_temps, i).iter().map(temp).collect(),
                hour_rain: day_hours(probs, i)
                    .iter()
                    .map(|x| x.as_f64().map(|x| x.round() as i64))
                    .collect(),
            })
        })
        .take(DAYS)
        .collect();
    if days.is_empty() {
        return None;
    }
    let code = v["current"]["weather_code"].as_i64()?;
    Some(Weather {
        temp_c: temp(&v["current"]["temperature_2m"])?,
        code,
        condition: wmo_words(code).to_string(),
        rain,
        days,
        fetched_at: String::new(),
    })
}

/// Blocking GET; call off the main thread. No redirects, so the host stays fixed.
fn get(url: &str) -> Result<String, String> {
    let agent: ureq::Agent = ureq::Agent::config_builder()
        .max_redirects(0)
        .timeout_global(Some(Duration::from_secs(10)))
        .user_agent("big-app")
        .build()
        .into();
    agent
        .get(url)
        .call()
        .map_err(|e| format!("weather: {e}"))?
        .into_body()
        .into_with_config()
        .limit(MAX_BODY)
        .read_to_string()
        .map_err(|e| format!("weather: {e}"))
}

#[tauri::command(async)]
pub fn weather_find_city(name: String) -> Result<Vec<City>, String> {
    let url = geocode_url(&name).ok_or("City must be 1 to 80 characters.")?;
    Ok(parse_cities(&get(&url)?))
}

/// Checks and rounds the owner's list: valid text and coordinates, no duplicates, at most 8.
pub fn clean_cities(cities: Vec<City>) -> Result<Vec<City>, String> {
    let mut out: Vec<City> = Vec::new();
    for c in cities {
        if !coords_ok(c.lat, c.lon) || !valid_city_text(&c.label) {
            return Err("not a valid city".into());
        }
        let c = City {
            label: c.label.trim().to_string(),
            lat: round1(c.lat),
            lon: round1(c.lon),
        };
        if !out.iter().any(|o| o.lat == c.lat && o.lon == c.lon) {
            out.push(c);
        }
    }
    if out.len() > MAX_CITIES {
        return Err(format!("At most {MAX_CITIES} cities."));
    }
    Ok(out)
}

#[tauri::command]
pub fn weather_set_cities(cities: Vec<City>, app: State<AppState>) -> Result<(), String> {
    let cities = clean_cities(cities)?;
    let mut s = app.settings.lock().map_err(|e| e.to_string())?;
    s.weather_cities = cities;
    save_settings(&app.settings_file, &s).map_err(|e| e.to_string())
}

/// One city's forecast: fresh from cache, else fetched; a failed fetch falls back to the cache.
fn city_weather(city: &City, today: &TodayState) -> Result<Option<Weather>, String> {
    let key = cache_key(city);
    let cached = today
        .weather
        .lock()
        .map_err(|e| e.to_string())?
        .get(&key)
        .cloned();
    if let Some((at, w)) = &cached
        && at.elapsed() < CACHE
    {
        return Ok(Some(w.clone()));
    }
    let now = chrono::Local::now();
    let fresh = get(&forecast_url(city))
        .and_then(|body| parse_forecast(&body).ok_or_else(|| "weather: unexpected answer".into()));
    Ok(match fresh {
        Ok(mut w) => {
            w.fetched_at = now.format("%Y-%m-%d %H:%M:%S").to_string();
            today
                .weather
                .lock()
                .map_err(|e| e.to_string())?
                .insert(key, (Instant::now(), w.clone()));
            Some(w)
        }
        Err(_) => cached.map(|(_, w)| w),
    })
}

#[tauri::command(async)]
pub fn today_weather(
    app: State<'_, AppState>,
    today: State<'_, TodayState>,
) -> Result<Vec<CityWeather>, String> {
    let cities = app
        .settings
        .lock()
        .map_err(|e| e.to_string())?
        .weather_cities
        .clone();
    let today = today.inner();
    // One request per city, at the same time (at most 8).
    std::thread::scope(|s| {
        let jobs: Vec<_> = cities
            .iter()
            .map(|c| s.spawn(move || city_weather(c, today)))
            .collect();
        cities
            .iter()
            .zip(jobs)
            .map(|(c, j)| {
                Ok(CityWeather {
                    city: c.clone(),
                    now: j.join().map_err(|_| "weather: thread failed")??,
                })
            })
            .collect()
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    const CITIES: &str = r#"{"results":[
      {"name":"Brooklyn","admin1":"New York","country_code":"US","latitude":40.6782,"longitude":-73.9442},
      {"name":"Monaco","country_code":"MC","latitude":43.7311,"longitude":7.4198},
      {"name":"Bad","country_code":"XX","latitude":123.0,"longitude":0.0}]}"#;

    fn forecast(hour: u32, probs: &str) -> String {
        format!(
            r#"{{"current":{{"time":"2026-11-15T{hour:02}:45","temperature_2m":13.14,"weather_code":2}},
            "daily":{{"time":["2026-11-15","2026-11-16"],"temperature_2m_max":[16.36,9.0],
              "temperature_2m_min":[8.6,1.0],"weather_code":[2,61],"precipitation_probability_max":[90,null],
              "apparent_temperature_max":[14.04,null],"wind_speed_10m_max":[18.26,9.0],
              "sunrise":["2026-11-15T06:40","2026-11-16T06:41"],"sunset":["2026-11-15T16:35",null]}},
            "hourly":{{"precipitation_probability":{probs},"temperature_2m":[{temps}]}}}}"#,
            temps = (0..48).map(|h| format!("{h}.04")).collect::<Vec<_>>().join(",")
        )
    }

    #[test]
    fn rounding_and_city_text() {
        assert_eq!(round1(40.6782), 40.7);
        assert!(valid_city_text("Brooklyn"));
        for bad in ["", "   ", &"a".repeat(81), "\n", "a\u{7}b"] {
            assert!(!valid_city_text(bad), "{bad:?}");
        }
    }

    #[test]
    fn urls() {
        assert_eq!(
            geocode_url(" São Paulo ").unwrap(),
            "https://geocoding-api.open-meteo.com/v1/search?name=S%C3%A3o%20Paulo&count=5"
        );
        assert_eq!(geocode_url("a\nb"), None);
        let u = forecast_url(&City {
            label: "x".into(),
            lat: 40.6782,
            lon: -74.0,
        });
        assert!(u.starts_with("https://api.open-meteo.com/v1/forecast?"));
        assert!(!u.contains("fahrenheit")); // °C from Rust; the UI converts
        for part in [
            "latitude=40.7&longitude=-74&",
            "forecast_days=7",
            "daily=temperature_2m_max,temperature_2m_min,weather_code,precipitation_probability_max,\
             apparent_temperature_max,wind_speed_10m_max,sunrise,sunset&",
            "hourly=precipitation_probability,temperature_2m&",
        ] {
            assert!(u.contains(part), "{part}");
        }
    }

    #[test]
    fn cities_from_sample() {
        let c = parse_cities(CITIES);
        assert_eq!(c.len(), 2); // out-of-range latitude dropped
        assert_eq!(
            c[0],
            City {
                label: "Brooklyn, New York, US".into(),
                lat: 40.7,
                lon: -73.9
            }
        );
        assert_eq!(c[1].label, "Monaco, MC");
        assert!(parse_cities("{}").is_empty());
    }

    #[test]
    fn forecast_and_rain_line() {
        let mut p = vec!["0"; 48];
        p[6] = "40";
        p[18] = "70";
        p[20] = "90";
        p[30] = "95"; // tomorrow: never today's rain line
        let probs = format!("[{}]", p.join(","));
        let at = |hour| parse_forecast(&forecast(hour, &probs));
        let w = at(9).unwrap();
        assert_eq!((w.temp_c, w.code), (13.1, 2));
        assert_eq!(w.condition, "Partly cloudy");
        assert_eq!(w.days.len(), 2);
        let d0 = &w.days[0];
        assert_eq!(
            (d0.date.as_str(), d0.high_c, d0.low_c, d0.code, d0.condition.as_str(), d0.rain_pct),
            ("2026-11-15", 16.4, 8.6, 2, "Partly cloudy", Some(90))
        );
        assert_eq!((d0.feels_c, d0.wind_kmh), (Some(14.0), Some(18.3)));
        assert_eq!((d0.sunrise.as_deref(), d0.sunset.as_deref()), (Some("06:40"), Some("16:35")));
        // Each day gets its own 24 hours.
        assert_eq!(d0.hour_temps_c.len(), 24);
        assert_eq!((d0.hour_temps_c[0], d0.hour_temps_c[23]), (Some(0.0), Some(23.0)));
        assert_eq!((d0.hour_rain[18], d0.hour_rain[20]), (Some(70), Some(90)));
        let d1 = &w.days[1];
        assert_eq!((d1.condition.as_str(), d1.rain_pct, d1.feels_c), ("Rain", None, None));
        assert_eq!((d1.sunset.as_deref(), d1.hour_temps_c[0], d1.hour_rain[6]), (None, Some(24.0), Some(95)));
        assert_eq!(w.rain.as_deref(), Some("Rain after 6 pm"));
        // The 6 pm hour has passed: the next one is 8 pm.
        assert_eq!(at(19).unwrap().rain.as_deref(), Some("Rain after 8 pm"));
        assert_eq!(at(21).unwrap().rain, None);
        assert_eq!(hour_words(0), "12 am");
        assert_eq!(hour_words(12), "12 pm");
        assert_eq!(parse_forecast("{}"), None);
    }

    #[test]
    fn clean_cities_rounds_dedupes_and_caps() {
        let c = |label: &str, lat, lon| City {
            label: label.into(),
            lat,
            lon,
        };
        let got = clean_cities(vec![
            c(" A ", 40.68, -73.94),
            c("B", 40.7, -73.9),
            c("C", 35.7, 139.7),
        ]);
        assert_eq!(got.unwrap(), [c("A", 40.7, -73.9), c("C", 35.7, 139.7)]);
        assert!(clean_cities(vec![c("", 1.0, 1.0)]).is_err());
        assert!(clean_cities(vec![c("X", 91.0, 1.0)]).is_err());
        let many: Vec<_> = (0..9).map(|i| c("X", i as f64, 0.0)).collect();
        assert!(clean_cities(many).is_err());
        assert_eq!(clean_cities(vec![]).unwrap(), []);
    }

    #[test]
    fn wmo_table() {
        assert_eq!(wmo_words(2), "Partly cloudy");
        assert_eq!(wmo_words(1234), "");
    }
}
