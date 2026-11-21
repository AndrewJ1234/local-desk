//! App settings, stored in `<app_config_dir>/settings.json` (never in the data folder).
use serde::{Deserialize, Serialize};
use std::io;
use std::path::{Path, PathBuf};

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(default)]
pub struct Settings {
    pub project_dir: Option<PathBuf>,
    pub capture_shortcut: String,
    pub launch_at_login: bool,
    /// In-app (not global) shortcut, e.g. `Alt+Space`.
    pub dictation_shortcut: String,
    pub nudge_enabled: bool,
    /// `HH:MM`, 24-hour, local time.
    pub nudge_time: String,
    /// Screen-time recording paused by the owner.
    pub screen_time_paused: bool,
    /// Old single weather city: read once into `weather_cities`, never written.
    #[serde(skip_serializing)]
    pub weather_city: Option<crate::markets::weather::City>,
    /// Cities for the weather card and sheet, first = the glance city (coordinates 1 decimal).
    pub weather_cities: Vec<crate::markets::weather::City>,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            project_dir: None,
            capture_shortcut: "CmdOrCtrl+Shift+N".to_string(),
            launch_at_login: false,
            dictation_shortcut: "Alt+Space".to_string(),
            nudge_enabled: true,
            nudge_time: "21:00".to_string(),
            screen_time_paused: false,
            weather_city: None,
            weather_cities: Vec::new(),
        }
    }
}

/// Missing or corrupt file gives defaults; a `project_dir` that no longer exists is dropped.
pub fn load_settings(file: &Path) -> Settings {
    let mut s: Settings = std::fs::read(file)
        .ok()
        .and_then(|b| serde_json::from_slice(&b).ok())
        .unwrap_or_default();
    if s.project_dir.as_ref().is_some_and(|p| !p.is_dir()) {
        s.project_dir = None;
    }
    if let Some(c) = s.weather_city.take()
        && s.weather_cities.is_empty()
    {
        s.weather_cities.push(c);
    }
    s
}

/// `"21:00"` → `(21, 0)`. Exactly two-digit hour 00–23 and minute 00–59.
pub fn parse_nudge_time(t: &str) -> Option<(u32, u32)> {
    let (h, m) = t.split_once(':')?;
    if h.len() != 2 || m.len() != 2 {
        return None;
    }
    let (h, m): (u32, u32) = (h.parse().ok()?, m.parse().ok()?);
    (h < 24 && m < 60).then_some((h, m))
}

pub fn save_settings(file: &Path, s: &Settings) -> io::Result<()> {
    if let Some(dir) = file.parent() {
        std::fs::create_dir_all(dir)?;
    }
    let json = serde_json::to_vec_pretty(s).map_err(io::Error::other)?;
    std::fs::write(file, json)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn load_missing_returns_default() {
        let t = tempfile::tempdir().unwrap();
        let s = load_settings(&t.path().join("settings.json"));
        assert_eq!(s, Settings::default());
        assert_eq!(s.capture_shortcut, "CmdOrCtrl+Shift+N");
        assert_eq!(s.dictation_shortcut, "Alt+Space");
        assert!(s.nudge_enabled);
        assert_eq!(s.nudge_time, "21:00");
        assert!(!s.screen_time_paused);
    }

    #[test]
    fn nudge_time_parsing() {
        assert_eq!(parse_nudge_time("21:00"), Some((21, 0)));
        assert_eq!(parse_nudge_time("00:59"), Some((0, 59)));
        assert_eq!(parse_nudge_time("24:00"), None);
        assert_eq!(parse_nudge_time("12:60"), None);
        assert_eq!(parse_nudge_time("9pm"), None);
        assert_eq!(parse_nudge_time("9:00"), None);
        assert_eq!(parse_nudge_time(""), None);
    }

    #[test]
    fn load_corrupt_returns_default() {
        let t = tempfile::tempdir().unwrap();
        let f = t.path().join("settings.json");
        std::fs::write(&f, "{not json").unwrap();
        assert_eq!(load_settings(&f), Settings::default());
    }

    #[test]
    fn load_drops_missing_project_dir() {
        let t = tempfile::tempdir().unwrap();
        let f = t.path().join("settings.json");
        let s = Settings {
            project_dir: Some(t.path().join("gone")),
            ..Settings::default()
        };
        save_settings(&f, &s).unwrap();
        assert_eq!(load_settings(&f).project_dir, None);
    }

    #[test]
    fn missing_fields_fall_back_to_defaults() {
        let t = tempfile::tempdir().unwrap();
        let f = t.path().join("settings.json");
        std::fs::write(&f, r#"{"launch_at_login":true}"#).unwrap();
        let s = load_settings(&f);
        assert!(s.launch_at_login);
        assert_eq!(s.capture_shortcut, "CmdOrCtrl+Shift+N");
        assert_eq!(s.nudge_time, "21:00");
    }

    #[test]
    fn roundtrip() {
        let t = tempfile::tempdir().unwrap();
        let f = t.path().join("cfg/settings.json");
        let proj = t.path().join("proj");
        std::fs::create_dir_all(&proj).unwrap();
        let s = Settings {
            project_dir: Some(proj),
            capture_shortcut: "Alt+X".into(),
            launch_at_login: true,
            dictation_shortcut: "CmdOrCtrl+Shift+D".into(),
            nudge_enabled: false,
            nudge_time: "07:30".into(),
            screen_time_paused: true,
            weather_city: None,
            weather_cities: vec![crate::markets::weather::City {
                label: "Brooklyn, New York, US".into(),
                lat: 40.7,
                lon: -73.9,
            }],
        };
        save_settings(&f, &s).unwrap();
        assert_eq!(load_settings(&f), s);
    }

    #[test]
    fn old_file_without_weather_city_still_loads() {
        let t = tempfile::tempdir().unwrap();
        let f = t.path().join("settings.json");
        std::fs::write(&f, r#"{"capture_shortcut":"Alt+X"}"#).unwrap();
        let s = load_settings(&f);
        assert_eq!(s.capture_shortcut, "Alt+X");
        assert_eq!(s.weather_city, None);
        assert!(s.weather_cities.is_empty());
    }

    #[test]
    fn old_single_weather_city_moves_into_the_list_and_is_not_written_back() {
        let t = tempfile::tempdir().unwrap();
        let f = t.path().join("settings.json");
        std::fs::write(
            &f,
            r#"{"weather_city":{"label":"Tokyo, JP","lat":35.7,"lon":139.7}}"#,
        )
        .unwrap();
        let s = load_settings(&f);
        assert_eq!(s.weather_city, None);
        assert_eq!(s.weather_cities.len(), 1);
        assert_eq!(s.weather_cities[0].label, "Tokyo, JP");
        save_settings(&f, &s).unwrap();
        let text = std::fs::read_to_string(&f).unwrap();
        assert!(!text.contains("\"weather_city\""), "{text}");
        assert_eq!(load_settings(&f), s);
    }
}
