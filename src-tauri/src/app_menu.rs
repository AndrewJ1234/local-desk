//! The menu bar. Tauri's default menu, except File holds New Tab (⌘T) and Close Tab (⌘W) in place
//! of Close Window, so ⌘W closes a pane and not the whole window (`menu://tab`). View also holds
//! the app-wide items (`menu://app`). A Browser submenu holds the page keys (`menu://browser`); its
//! items are built disabled and `menu_browser_keys` enables them only in the Browser workspace, so
//! the keys reach other panes. A menu accelerator takes the key before any webview sees it. Each
//! item sends one event to the main webview. Accelerators use CmdOrCtrl (⌘ on macOS, Ctrl elsewhere).
use tauri::menu::{
    AboutMetadata, Menu, MenuEvent, MenuItem, MenuItemKind, PredefinedMenuItem, Submenu,
};
use tauri::{AppHandle, Emitter, Runtime};

/// The event a menu item sends to the main webview, and its payload, by item id.
fn event_for(id: &str) -> Option<(&'static str, &str)> {
    match id {
        "new-tab" => Some(("menu://new-tab", "")),
        "close-tab" => Some(("menu://close-tab", "")),
        "ws-1" | "ws-2" | "ws-3" | "ws-4" | "ws-5" | "ws-6" | "palette" | "go-to-file"
        | "sidebar" | "search-notes" | "toggle-terminal" | "show-files" | "show-git"
        | "next-tab" | "prev-tab" | "new-ai-terminal" => Some(("menu://app", id)),
        // Cursor / VS Code's second keys for the same actions.
        "commands" => Some(("menu://app", "palette")),
        "toggle-panel" => Some(("menu://app", "toggle-terminal")),
        _ => match id.strip_prefix("browser-")? {
            "location" | "reload" | "back" | "forward" | "space-1" | "space-2" | "space-3"
            | "space-4" | "space-5" | "space-6" | "space-7" | "space-8" | "space-9" | "save" => {
                Some(("menu://browser", &id["browser-".len()..]))
            }
            _ => None,
        },
    }
}

pub fn on_event<R: Runtime>(app: &AppHandle<R>, event: MenuEvent) {
    if let Some((name, payload)) = event_for(event.id.as_ref()) {
        let _ = app.emit_to("main", name, payload.to_string());
    }
}

/// Enables or disables the Browser menu's items. They hold ⌘L, ⌘R, ⌘[, ⌘] and ⌃1–9, which must
/// reach the editor and terminal outside the Browser, so they are on only while it is showing.
#[tauri::command]
pub fn menu_browser_keys<R: Runtime>(app: AppHandle<R>, on: bool) -> Result<(), String> {
    let menu = app.menu().ok_or("no menu")?;
    let sub = menu
        .get("browser-menu")
        .and_then(|k| k.as_submenu().cloned())
        .ok_or("no Browser menu")?;
    for item in sub.items().map_err(|e| e.to_string())? {
        if let MenuItemKind::MenuItem(i) = item {
            i.set_enabled(on).map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}

pub fn build<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<Menu<R>> {
    let name = app.package_info().name.clone();
    let about = AboutMetadata {
        name: Some(name.clone()),
        version: Some(app.package_info().version.to_string()),
        ..Default::default()
    };
    let sep = || PredefinedMenuItem::separator(app);
    let item = |id: &str, label: &str, on: bool, key: &str| {
        MenuItem::with_id(app, id, label, on, Some(key))
    };
    let workspaces = ["Browser", "Today", "Code", "Notes", "Habits", "Finance"];
    let ws = (1..=6)
        .map(|n| {
            item(
                &format!("ws-{n}"),
                workspaces[n - 1],
                true,
                &format!("CmdOrCtrl+{n}"),
            )
        })
        .collect::<tauri::Result<Vec<_>>>()?;
    let view = Submenu::new(app, "View", true)?;
    for i in &ws {
        view.append(i)?;
    }
    view.append(&sep()?)?;
    view.append(&item("palette", "Command Palette", true, "CmdOrCtrl+K")?)?;
    view.append(&item(
        "commands",
        "Show All Commands",
        true,
        "CmdOrCtrl+Shift+P",
    )?)?;
    view.append(&item("go-to-file", "Go to File", true, "CmdOrCtrl+P")?)?;
    view.append(&item("sidebar", "Toggle Sidebar", true, "CmdOrCtrl+B")?)?;
    // VS Code's keys for these panels.
    view.append(&item("show-files", "Files", true, "CmdOrCtrl+Shift+E")?)?;
    view.append(&item("show-git", "Git", true, "Ctrl+Shift+G")?)?;
    // Control + ` (not ⌘): the terminal under the file in Code, like VS Code.
    view.append(&item("toggle-terminal", "Toggle Terminal", true, "Ctrl+`")?)?;
    view.append(&item("toggle-panel", "Toggle Panel", true, "CmdOrCtrl+J")?)?;
    // Zed's Spawn Task key; here it opens a terminal running the AI command from settings.
    view.append(&item(
        "new-ai-terminal",
        "New AI Terminal",
        true,
        "CmdOrCtrl+Shift+R",
    )?)?;
    view.append(&item("next-tab", "Next Tab", true, "CmdOrCtrl+Shift+]")?)?;
    view.append(&item(
        "prev-tab",
        "Previous Tab",
        true,
        "CmdOrCtrl+Shift+[",
    )?)?;
    view.append(&item(
        "search-notes",
        "Search Text",
        true,
        "CmdOrCtrl+Shift+F",
    )?)?;
    #[cfg(target_os = "macos")]
    view.append(&PredefinedMenuItem::fullscreen(app, None)?)?;
    // Built disabled; Shell enables it while the Browser is showing (menu_browser_keys).
    let browser = Submenu::with_id(app, "browser-menu", "Browser", true)?;
    browser.append(&item(
        "browser-location",
        "Open Location",
        false,
        "CmdOrCtrl+L",
    )?)?;
    browser.append(&item("browser-reload", "Reload", false, "CmdOrCtrl+R")?)?;
    browser.append(&item("browser-back", "Back", false, "CmdOrCtrl+[")?)?;
    browser.append(&item("browser-forward", "Forward", false, "CmdOrCtrl+]")?)?;
    browser.append(&sep()?)?;
    browser.append(&item(
        "browser-save",
        "Save to Folder…",
        false,
        "CmdOrCtrl+S",
    )?)?;
    browser.append(&sep()?)?;
    for n in 1..=9 {
        browser.append(&item(
            &format!("browser-space-{n}"),
            &format!("Space {n}"),
            false,
            &format!("Ctrl+{n}"),
        )?)?;
    }
    Menu::with_items(
        app,
        &[
            #[cfg(target_os = "macos")]
            &Submenu::with_items(
                app,
                name,
                true,
                &[
                    &PredefinedMenuItem::about(app, None, Some(about.clone()))?,
                    &sep()?,
                    &PredefinedMenuItem::services(app, None)?,
                    &sep()?,
                    &PredefinedMenuItem::hide(app, None)?,
                    &PredefinedMenuItem::hide_others(app, None)?,
                    &sep()?,
                    &PredefinedMenuItem::quit(app, None)?,
                ],
            )?,
            &Submenu::with_items(
                app,
                "File",
                true,
                &[
                    &MenuItem::with_id(app, "new-tab", "New Tab", true, Some("CmdOrCtrl+T"))?,
                    &MenuItem::with_id(app, "close-tab", "Close Tab", true, Some("CmdOrCtrl+W"))?,
                    #[cfg(not(target_os = "macos"))]
                    &PredefinedMenuItem::quit(app, None)?,
                ],
            )?,
            // Without these items copy and paste stop working in the webviews.
            &Submenu::with_items(
                app,
                "Edit",
                true,
                &[
                    &PredefinedMenuItem::undo(app, None)?,
                    &PredefinedMenuItem::redo(app, None)?,
                    &sep()?,
                    &PredefinedMenuItem::cut(app, None)?,
                    &PredefinedMenuItem::copy(app, None)?,
                    &PredefinedMenuItem::paste(app, None)?,
                    &PredefinedMenuItem::select_all(app, None)?,
                ],
            )?,
            &view,
            &browser,
            &Submenu::with_items(
                app,
                "Window",
                true,
                &[
                    &PredefinedMenuItem::minimize(app, None)?,
                    &PredefinedMenuItem::maximize(app, None)?,
                ],
            )?,
            #[cfg(not(target_os = "macos"))]
            &Submenu::with_items(
                app,
                "Help",
                true,
                &[&PredefinedMenuItem::about(app, None, Some(about))?],
            )?,
        ],
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn items_route_to_their_events() {
        assert_eq!(event_for("new-tab"), Some(("menu://new-tab", "")));
        assert_eq!(event_for("close-tab"), Some(("menu://close-tab", "")));
        assert_eq!(event_for("ws-3"), Some(("menu://app", "ws-3")));
        assert_eq!(event_for("palette"), Some(("menu://app", "palette")));
        assert_eq!(
            event_for("toggle-terminal"),
            Some(("menu://app", "toggle-terminal"))
        );
        assert_eq!(event_for("show-files"), Some(("menu://app", "show-files")));
        assert_eq!(event_for("show-git"), Some(("menu://app", "show-git")));
        assert_eq!(event_for("commands"), Some(("menu://app", "palette")));
        assert_eq!(
            event_for("toggle-panel"),
            Some(("menu://app", "toggle-terminal"))
        );
        assert_eq!(event_for("next-tab"), Some(("menu://app", "next-tab")));
        assert_eq!(
            event_for("new-ai-terminal"),
            Some(("menu://app", "new-ai-terminal"))
        );
        assert_eq!(event_for("prev-tab"), Some(("menu://app", "prev-tab")));
        assert_eq!(
            event_for("browser-space-9"),
            Some(("menu://browser", "space-9"))
        );
        assert_eq!(event_for("browser-back"), Some(("menu://browser", "back")));
        assert_eq!(event_for("browser-save"), Some(("menu://browser", "save")));
        // Tray items share the app's menu events; they must not reach the main webview.
        for id in ["open", "capture", "launch", "quit", "", "browser-menu"] {
            assert_eq!(event_for(id), None, "{id}");
        }
    }
}
