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
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            project_dir: None,
            capture_shortcut: "CmdOrCtrl+Shift+N".to_string(),
            launch_at_login: false,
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
    s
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
        };
        save_settings(&f, &s).unwrap();
        assert_eq!(load_settings(&f), s);
    }
}
