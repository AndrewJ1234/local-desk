//! Quick-capture window, its global shortcut, and launch-at-login.
use crate::settings::save_settings;
use crate::state::AppState;
use tauri::{AppHandle, Manager, State};
use tauri_plugin_autostart::ManagerExt;
use tauri_plugin_global_shortcut::GlobalShortcutExt;

pub const LABEL: &str = "capture";

pub fn show(app: &AppHandle) {
    if let Some(w) = app.get_webview_window(LABEL) {
        let _ = w.center();
        let _ = w.show();
        let _ = w.set_focus();
    }
}

#[tauri::command]
pub fn hide_capture(app: AppHandle) {
    if let Some(w) = app.get_webview_window(LABEL) {
        let _ = w.hide();
    }
    // If the main window is not visible, hide the whole app so macOS returns
    // focus to the app the owner came from.
    let main_visible = app
        .get_webview_window("main")
        .and_then(|w| w.is_visible().ok())
        .unwrap_or(false);
    if !main_visible {
        #[cfg(target_os = "macos")]
        let _ = app.hide();
    }
}

#[tauri::command]
pub fn set_capture_shortcut(
    app: AppHandle,
    state: State<AppState>,
    accel: String,
) -> Result<(), String> {
    let old = {
        state
            .settings
            .lock()
            .map_err(|_| "settings lock poisoned".to_string())?
            .capture_shortcut
            .clone()
    };
    if accel == old {
        return Ok(());
    }
    app.global_shortcut()
        .unregister(old.as_str())
        .map_err(|e| e.to_string())?;
    if let Err(e) = app.global_shortcut().register(accel.as_str()) {
        let _ = app.global_shortcut().register(old.as_str());
        return Err(e.to_string());
    }
    let mut s = state
        .settings
        .lock()
        .map_err(|_| "settings lock poisoned".to_string())?;
    s.capture_shortcut = accel;
    save_settings(&state.settings_file, &s).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn set_launch_at_login(app: AppHandle, state: State<AppState>, on: bool) -> Result<(), String> {
    if on {
        app.autolaunch().enable()
    } else {
        app.autolaunch().disable()
    }
    .map_err(|e| e.to_string())?;
    let mut s = state
        .settings
        .lock()
        .map_err(|_| "settings lock poisoned".to_string())?;
    s.launch_at_login = on;
    save_settings(&state.settings_file, &s).map_err(|e| e.to_string())
}

/// Register the configured shortcut and wire presses to the capture window.
pub fn init_shortcut(app: &AppHandle, accel: &str) {
    let _ = app.global_shortcut().register(accel);
}
