//! Menu-bar tray: open, quick capture, launch at login, quit.
use crate::capture_window;
use crate::settings::save_settings;
use crate::state::AppState;
use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use std::sync::OnceLock;
use tauri::{AppHandle, Manager, Wry};
use tauri_plugin_autostart::ManagerExt;

static LAUNCH_ITEM: OnceLock<CheckMenuItem<Wry>> = OnceLock::new();

pub fn build(app: &AppHandle, launch_at_login: bool) -> tauri::Result<()> {
    let open = MenuItem::with_id(app, "open", "Open big-app", true, None::<&str>)?;
    let capture = MenuItem::with_id(app, "capture", "Quick capture", true, None::<&str>)?;
    let launch = CheckMenuItem::with_id(
        app,
        "launch",
        "Launch at login",
        true,
        launch_at_login,
        None::<&str>,
    )?;
    let _ = LAUNCH_ITEM.set(launch.clone());
    let quit = MenuItem::with_id(app, "quit", "Quit big-app", true, None::<&str>)?;
    let sep = PredefinedMenuItem::separator(app)?;
    let menu = Menu::with_items(app, &[&open, &capture, &launch, &sep, &quit])?;

    let mut builder = TrayIconBuilder::with_id("main")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "open" => show_main(app),
            "capture" => capture_window::show(app),
            "launch" => toggle_launch(app),
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_main(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }
    builder.build(app)?;
    Ok(())
}

pub fn show_main(app: &AppHandle) {
    if let Some(w) = app.get_window("main") {
        let _ = w.show();
        let _ = w.set_focus();
    }
}

/// Enable/disable autostart, persist the choice, and keep the tray check in step.
fn apply_launch(app: &AppHandle, enabled: bool) -> Result<(), String> {
    let state = app.state::<AppState>();
    let autolaunch = app.autolaunch();
    let applied = if enabled {
        autolaunch.enable()
    } else {
        autolaunch.disable()
    };
    if let Err(e) = applied {
        // The OS check item flips on click; put it back to the saved value.
        if let (Some(item), Ok(s)) = (LAUNCH_ITEM.get(), state.settings.lock()) {
            let _ = item.set_checked(s.launch_at_login);
        }
        return Err(e.to_string());
    }
    if let Ok(mut s) = state.settings.lock() {
        s.launch_at_login = enabled;
        let _ = save_settings(&state.settings_file, &s);
    }
    if let Some(item) = LAUNCH_ITEM.get() {
        let _ = item.set_checked(enabled);
    }
    Ok(())
}

fn toggle_launch(app: &AppHandle) {
    let current = match app.state::<AppState>().settings.lock() {
        Ok(s) => s.launch_at_login,
        Err(_) => return,
    };
    let _ = apply_launch(app, !current);
}

#[tauri::command]
pub fn set_launch_at_login(app: AppHandle, enabled: bool) -> Result<(), String> {
    apply_launch(&app, enabled)
}
