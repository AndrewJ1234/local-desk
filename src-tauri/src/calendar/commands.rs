//! Tauri commands for Calendar + Reminders on Today. Every EventKit call runs on a blocking
//! thread; the checks live in the plain fns in `mod.rs`.
use super::eventkit::EventKitStore;
use super::{
    Access, CalEvent, CalReminder, CalSource, CalendarStore, DayView, create_list_checked,
    day_view, require_access, save_event_checked, save_reminder_checked,
};
use std::sync::{Arc, OnceLock};
use tauri::State;

/// The app's one EventKit store, made on first use.
#[derive(Default)]
pub struct Calendar(Arc<OnceLock<EventKitStore>>);

async fn run<T: Send + 'static>(
    cal: State<'_, Calendar>,
    f: impl FnOnce(&EventKitStore) -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    let s = cal.0.clone();
    // The store is made on the blocking thread, not the async runtime's.
    tauri::async_runtime::spawn_blocking(move || f(s.get_or_init(EventKitStore::new)))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn calendar_status(cal: State<'_, Calendar>) -> Result<Access, String> {
    run(cal, |s| Ok(s.access())).await
}

#[tauri::command]
pub async fn calendar_request_access(cal: State<'_, Calendar>) -> Result<Access, String> {
    run(cal, |s| s.request_access()).await
}

#[tauri::command]
pub fn calendar_open_settings() -> Result<(), String> {
    std::process::Command::new("/usr/bin/open")
        .arg(format!(
            "x-apple.systempreferences:com.apple.preference.security?{}",
            super::eventkit::settings_pane()
        ))
        .spawn()
        .map(drop)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn calendar_day(
    cal: State<'_, Calendar>,
    start_ms: i64,
    end_ms: i64,
) -> Result<DayView, String> {
    run(cal, move |s| day_view(s, start_ms, end_ms)).await
}

#[tauri::command]
pub async fn calendar_sources(cal: State<'_, Calendar>) -> Result<Vec<CalSource>, String> {
    run(cal, |s| {
        require_access(s)?;
        s.sources()
    })
    .await
}

#[tauri::command]
pub async fn event_save(cal: State<'_, Calendar>, event: CalEvent) -> Result<CalEvent, String> {
    run(cal, move |s| save_event_checked(s, &event)).await
}

#[tauri::command]
pub async fn event_delete(cal: State<'_, Calendar>, id: String) -> Result<(), String> {
    run(cal, move |s| {
        require_access(s)?;
        s.delete_event(&id)
    })
    .await
}

#[tauri::command]
pub async fn reminder_save(
    cal: State<'_, Calendar>,
    reminder: CalReminder,
) -> Result<CalReminder, String> {
    run(cal, move |s| save_reminder_checked(s, &reminder)).await
}

#[tauri::command]
pub async fn reminder_list_create(
    cal: State<'_, Calendar>,
    title: String,
) -> Result<CalSource, String> {
    run(cal, move |s| create_list_checked(s, &title)).await
}

#[tauri::command]
pub async fn reminder_set_done(
    cal: State<'_, Calendar>,
    id: String,
    done: bool,
) -> Result<(), String> {
    run(cal, move |s| {
        require_access(s)?;
        s.set_done(&id, done)
    })
    .await
}

#[tauri::command]
pub async fn reminder_delete(cal: State<'_, Calendar>, id: String) -> Result<(), String> {
    run(cal, move |s| {
        require_access(s)?;
        s.delete_reminder(&id)
    })
    .await
}

#[tauri::command]
pub async fn reminders_done(
    cal: State<'_, Calendar>,
    ids: Vec<String>,
) -> Result<Vec<String>, String> {
    run(cal, move |s| {
        require_access(s)?;
        s.done_ids(&ids)
    })
    .await
}
