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
