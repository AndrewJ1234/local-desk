//! Quick-capture window, its global shortcut, and launch-at-login.
use crate::settings::save_settings;
use crate::state::AppState;
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::{AppHandle, Manager, State};
use tauri_plugin_autostart::ManagerExt;
use tauri_plugin_global_shortcut::GlobalShortcutExt;

pub const LABEL: &str = "capture";

/// Whether dismissing the capture window should hide big-app so macOS returns focus
/// to the app the owner was in. Recorded when the window is shown.
static RETURN_TO_PREVIOUS_APP: AtomicBool = AtomicBool::new(false);

/// A press while the capture window is already up keeps the earlier answer; otherwise
/// return to the previous app unless big-app's main window had focus.
fn return_to_previous_app(capture_visible: bool, main_focused: bool, previous: bool) -> bool {
    if capture_visible {
        previous
    } else {
        !main_focused
    }
}

pub fn show(app: &AppHandle) {
    if let Some(w) = app.get_webview_window(LABEL) {
        let main_focused = app
            .get_webview_window("main")
            .and_then(|m| m.is_focused().ok())
            .unwrap_or(false);
        let next = return_to_previous_app(
            w.is_visible().unwrap_or(false),
            main_focused,
            RETURN_TO_PREVIOUS_APP.load(Ordering::Relaxed),
        );
        RETURN_TO_PREVIOUS_APP.store(next, Ordering::Relaxed);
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
    // Hide the whole app so macOS returns focus to the app the owner came from.
    if RETURN_TO_PREVIOUS_APP.load(Ordering::Relaxed) {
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

#[cfg(test)]
mod tests {
    use super::return_to_previous_app;

    #[test]
    fn returns_to_previous_app_unless_main_had_focus() {
        assert!(return_to_previous_app(false, false, false));
        assert!(!return_to_previous_app(false, true, true));
    }

    #[test]
    fn repeat_press_keeps_first_answer() {
        // Second press: capture window is up and focused, main is not.
        assert!(!return_to_previous_app(true, false, false));
        assert!(return_to_previous_app(true, false, true));
    }
}
