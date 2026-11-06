//! Menu-bar tray: open, quick capture, launch at login, quit.
use crate::capture_window;
use crate::settings::save_settings;
use crate::state::AppState;
use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager};
use tauri_plugin_autostart::ManagerExt;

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
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.set_focus();
    }
}

fn toggle_launch(app: &AppHandle) {
    let state = app.state::<AppState>();
    let next = match state.settings.lock() {
        Ok(s) => !s.launch_at_login,
        Err(_) => return,
    };
    let autolaunch = app.autolaunch();
    let applied = if next {
        autolaunch.enable()
    } else {
        autolaunch.disable()
    };
    if applied.is_err() {
        return;
    }
    if let Ok(mut s) = state.settings.lock() {
        s.launch_at_login = next;
        let _ = save_settings(&state.settings_file, &s);
    }
}
