//! Weather from Open-Meteo (spec 2026-11-15 today dashboard §3). Privacy-critical: network code.
//! A request carries a typed city name (geocoding) or city-level coordinates rounded to 1 decimal
//! (forecast) and nothing else. No key, no cookies, no account.
use crate::settings::save_settings;
use crate::state::AppState;
use serde::{Deserialize, Serialize};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::State;

const GEOCODE: &str = "https://geocoding-api.open-meteo.com/v1/search";
const FORECAST: &str = "https://api.open-meteo.com/v1/forecast";
const MAX_BODY: u64 = 1 << 20;
const CACHE: Duration = Duration::from_secs(30 * 60);

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct City {
    pub label: String,
    pub lat: f64,
    pub lon: f64,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Weather {
    pub city: String,
    pub temp_f: i32,
    pub condition: String,
    pub high_f: i32,
    pub low_f: i32,
    pub rain: Option<String>,
    pub fetched_at: String,
}

/// Last answer kept in memory only (public data, never saved).
#[derive(Default)]
pub struct TodayState {
    weather: Mutex<Option<(Instant, Weather)>>,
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
         &daily=temperature_2m_max,temperature_2m_min&hourly=precipitation_probability\
         &temperature_unit=fahrenheit&timezone=auto&forecast_days=1",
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
pub fn parse_forecast(body: &str, city: &City) -> Option<Weather> {
    let v: serde_json::Value = serde_json::from_str(body).ok()?;
    // The hour now in the city ("2026-11-15T16:45", timezone=auto), not on this Mac:
    // the hourly array is in city time too.
    let now_hour: usize = v["current"]["time"].as_str()?.get(11..13)?.parse().ok()?;
    let rounded = |x: &serde_json::Value| {
        x.as_f64()
            .filter(|t| t.is_finite())
            .map(|t| t.round() as i32)
    };
    let probs = v["hourly"]["precipitation_probability"].as_array();
    // forecast_days=1: hourly index == hour of the day.
    let rain = probs.and_then(|p| {
        p.iter()
            .enumerate()
            .skip(now_hour)
            .find(|(_, x)| x.as_f64().is_some_and(|x| x >= 50.0))
            .map(|(h, _)| format!("Rain after {}", hour_words(h)))
    });
    Some(Weather {
        city: city.label.clone(),
        temp_f: rounded(&v["current"]["temperature_2m"])?,
        condition: wmo_words(v["current"]["weather_code"].as_i64()?).to_string(),
        high_f: rounded(&v["daily"]["temperature_2m_max"][0])?,
        low_f: rounded(&v["daily"]["temperature_2m_min"][0])?,
        rain,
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

#[tauri::command]
pub fn weather_set_city(
    city: City,
    app: State<AppState>,
    today: State<TodayState>,
) -> Result<(), String> {
    if !coords_ok(city.lat, city.lon) || !valid_city_text(&city.label) {
        return Err("not a valid city".into());
    }
    let city = City {
        label: city.label.trim().to_string(),
        lat: round1(city.lat),
        lon: round1(city.lon),
    };
    let mut s = app.settings.lock().map_err(|e| e.to_string())?;
    s.weather_city = Some(city);
    save_settings(&app.settings_file, &s).map_err(|e| e.to_string())?;
    *today.weather.lock().map_err(|e| e.to_string())? = None;
    Ok(())
}

#[tauri::command(async)]
pub fn today_weather(
    app: State<'_, AppState>,
    today: State<'_, TodayState>,
) -> Result<Option<Weather>, String> {
    let city = app
        .settings
        .lock()
        .map_err(|e| e.to_string())?
        .weather_city
        .clone();
    let Some(city) = city else { return Ok(None) };
    let cached = today.weather.lock().map_err(|e| e.to_string())?.clone();
    if let Some((at, w)) = &cached {
        if at.elapsed() < CACHE && w.city == city.label {
            return Ok(Some(w.clone()));
        }
    }
    let now = chrono::Local::now();
    let fresh = get(&forecast_url(&city)).and_then(|body| {
        parse_forecast(&body, &city).ok_or_else(|| "weather: unexpected answer".to_string())
    });
    match fresh {
        Ok(mut w) => {
            w.fetched_at = now.format("%Y-%m-%d %H:%M:%S").to_string();
            *today.weather.lock().map_err(|e| e.to_string())? = Some((Instant::now(), w.clone()));
            Ok(Some(w))
        }
        Err(e) => cached.map(|(_, w)| Some(w)).ok_or(e),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const CITIES: &str = r#"{"results":[
      {"name":"Brooklyn","admin1":"New York","country_code":"US","latitude":40.6782,"longitude":-73.9442},
      {"name":"Monaco","country_code":"MC","latitude":43.7311,"longitude":7.4198},
      {"name":"Bad","country_code":"XX","latitude":123.0,"longitude":0.0}]}"#;

    fn nyc() -> City {
        City {
            label: "Brooklyn, New York, US".into(),
            lat: 40.7,
            lon: -73.9,
        }
    }

    fn forecast(hour: u32, probs: &str) -> String {
        format!(
            r#"{{"current":{{"time":"2026-11-15T{hour:02}:45","temperature_2m":55.6,"weather_code":2}},
            "daily":{{"temperature_2m_max":[61.4],"temperature_2m_min":[47.5]}},
            "hourly":{{"precipitation_probability":{probs}}}}}"#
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
        for part in [
            "latitude=40.7&longitude=-74&",
            "temperature_unit=fahrenheit",
            "forecast_days=1",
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
        let mut p = vec!["0"; 24];
        p[6] = "40";
        p[18] = "70";
        p[20] = "90";
        let probs = format!("[{}]", p.join(","));
        let at = |hour| parse_forecast(&forecast(hour, &probs), &nyc());
        let w = at(9).unwrap();
        assert_eq!((w.temp_f, w.high_f, w.low_f), (56, 61, 48));
        assert_eq!(w.condition, "Partly cloudy");
        assert_eq!(w.rain.as_deref(), Some("Rain after 6 pm"));
        // The 6 pm hour has passed: the next one is 8 pm.
        assert_eq!(at(19).unwrap().rain.as_deref(), Some("Rain after 8 pm"));
        assert_eq!(at(21).unwrap().rain, None);
        assert_eq!(hour_words(0), "12 am");
        assert_eq!(hour_words(12), "12 pm");
        assert_eq!(parse_forecast("{}", &nyc()), None);
    }

    #[test]
    fn wmo_table() {
        assert_eq!(wmo_words(2), "Partly cloudy");
        assert_eq!(wmo_words(1234), "");
    }
}
