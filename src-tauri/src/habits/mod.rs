//! Habits: owner-marked habits and screen time measured on this Mac (spec 2026-11-08).
pub mod db;
pub mod probe;
pub mod recorder;
pub mod sample;

use std::sync::Mutex;

/// The open habits database; `None` if it failed to open (Habits shows the error).
pub struct HabitsState {
    pub db: Mutex<Result<db::HabitsDb, String>>,
}

/// Which big-app workspace is in front, so time in big-app can count as e.g. "big-app · Code".
pub struct ScreenState {
    pub workspace: Mutex<String>,
}

impl Default for ScreenState {
    fn default() -> Self {
        Self {
            workspace: Mutex::new("Today".into()),
        }
    }
}

// ---- Commands (main window only) ---------------------------------------------------------

use crate::settings::save_settings;
use crate::state::AppState;
use chrono::{Local, NaiveDate};
use db::{Habit, HabitsDb, UsageRow};
use tauri::State;

/// Accepts only `YYYY-MM-DD`.
pub fn parse_day(s: &str) -> Result<NaiveDate, String> {
    if s.len() != 10 {
        return Err(format!("not a YYYY-MM-DD day: {s:?}"));
    }
    NaiveDate::parse_from_str(s, "%Y-%m-%d").map_err(|_| format!("not a YYYY-MM-DD day: {s:?}"))
}

fn with_db<T>(
    st: &State<HabitsState>,
    f: impl FnOnce(&HabitsDb) -> Result<T, String>,
) -> Result<T, String> {
    let guard = st.db.lock().map_err(|e| e.to_string())?;
    match &*guard {
        Ok(db) => f(db),
        Err(e) => Err(format!("Habits are unavailable: {e}")),
    }
}

#[derive(serde::Serialize)]
pub struct HabitsData {
    marks: Vec<(i64, String)>,
    usage: Vec<UsageRow>,
}

#[tauri::command]
pub fn habits_list(st: State<HabitsState>) -> Result<Vec<Habit>, String> {
    with_db(&st, |db| db.habits())
}

#[tauri::command]
pub fn habit_save(st: State<HabitsState>, habit: Habit) -> Result<i64, String> {
    if habit.name.trim().is_empty() {
        return Err("a habit needs a name".into());
    }
    with_db(&st, |db| db.save(&habit))
}

#[tauri::command]
pub fn habit_archive(st: State<HabitsState>, id: i64) -> Result<(), String> {
    with_db(&st, |db| db.archive(id))
}

#[tauri::command]
pub fn habit_delete(st: State<HabitsState>, id: i64) -> Result<(), String> {
    with_db(&st, |db| db.delete(id))
}

#[tauri::command]
pub fn habit_mark(st: State<HabitsState>, id: i64, day: String, on: bool) -> Result<(), String> {
    let day = parse_day(&day)?;
    with_db(&st, |db| db.mark(id, day, on, Local::now().date_naive()))
}

#[tauri::command]
pub fn habits_data(st: State<HabitsState>, from: String, to: String) -> Result<HabitsData, String> {
    let (from, to) = (parse_day(&from)?, parse_day(&to)?);
    with_db(&st, |db| {
        Ok(HabitsData {
            marks: db.marks(from, to)?,
            usage: db.usage(from, to)?,
        })
    })
}

#[tauri::command]
pub fn screen_pause(state: State<AppState>, on: bool) -> Result<(), String> {
    let mut s = state.settings.lock().map_err(|e| e.to_string())?;
    s.screen_time_paused = on;
    save_settings(&state.settings_file, &s).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn screen_delete_day(st: State<HabitsState>, day: String) -> Result<(), String> {
    let day = parse_day(&day)?;
    with_db(&st, |db| db.delete_usage_day(day))
}

#[tauri::command]
pub fn blocklist_get(st: State<HabitsState>) -> Result<Vec<String>, String> {
    with_db(&st, |db| db.blocklist())
}

#[tauri::command]
pub fn blocklist_set(st: State<HabitsState>, domains: Vec<String>) -> Result<(), String> {
    with_db(&st, |db| db.set_blocklist(&domains))
}

#[tauri::command]
pub fn screen_workspace(st: State<ScreenState>, label: String) -> Result<(), String> {
    *st.workspace.lock().map_err(|e| e.to_string())? = label;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn days_must_be_iso() {
        assert_eq!(
            parse_day("2026-11-08"),
            Ok(NaiveDate::from_ymd_opt(2026, 11, 8).unwrap())
        );
        assert!(parse_day("11/08/2026").is_err());
        assert!(parse_day("2026-11-8").is_err());
        assert!(parse_day("").is_err());
        assert!(parse_day("2026-13-01").is_err());
    }
}
