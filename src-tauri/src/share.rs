//! Shares a note's text through the macOS Share menu. Privacy: big-app sends nothing itself;
//! the owner picks the target, and only a note inside the data folder can be read here.
use std::path::Path;
use tauri::{AppHandle, State};

use crate::notes::read_text_in;
use crate::state::AppState;

/// Title (file name without `.md`), blank line, body; the body alone when it already starts with that title.
pub fn share_text(path: &Path, body: &str) -> String {
    let stem = path.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
    if body.trim_start().starts_with(&format!("# {stem}")) {
        return body.to_string();
    }
    format!("{stem}\n\n{body}")
}

#[tauri::command]
pub fn share_note(app: AppHandle, state: State<AppState>, path: String, x: f64, y: f64) -> Result<(), String> {
    let body = read_text_in(&state.guard().map_err(|e| e.to_string())?, Path::new(&path)).map_err(|e| e.to_string())?;
    let text = share_text(Path::new(&path), &body);
    #[cfg(target_os = "macos")]
    {
        let a = app.clone();
        app.run_on_main_thread(move || show_picker(&a, &text, x, y)).map_err(|e| e.to_string())?;
    }
    #[cfg(not(target_os = "macos"))]
    let _ = (app, text, x, y);
    Ok(())
}

#[cfg(target_os = "macos")]
fn show_picker(app: &AppHandle, text: &str, x: f64, y: f64) {
    use objc2::rc::Retained;
    use objc2::runtime::AnyObject;
    use objc2::{AnyThread, MainThreadMarker};
    use objc2_app_kit::{NSSharingServicePicker, NSView};
    use objc2_foundation::{NSArray, NSPoint, NSRect, NSRectEdge, NSSize, NSString};
    use tauri::Manager;

    if MainThreadMarker::new().is_none() {
        return;
    }
    let Some(win) = app.get_webview_window("main") else { return };
    let Ok(ptr) = win.ns_view() else { return };
    // SAFETY: Tauri returns the window's live WKWebView; we are on the main thread and only borrow it.
    let view: &NSView = unsafe { &*(ptr as *const NSView) };
    // WKWebView is flipped (top-left origin), so CSS px map directly; convert if it ever isn't.
    let y = if view.isFlipped() { y } else { view.bounds().size.height - y };
    let rect = NSRect::new(NSPoint::new(x, y), NSSize::new(1.0, 1.0));
    let item: Retained<AnyObject> = NSString::from_str(text).into();
    let items = NSArray::from_retained_slice(&[item]);
    // SAFETY: `items` holds one NSString, which the picker accepts as a share item.
    let picker = unsafe { NSSharingServicePicker::initWithItems(NSSharingServicePicker::alloc(), &items) };
    // MaxY = below the point in a flipped view.
    picker.showRelativeToRect_ofView_preferredEdge(rect, view, NSRectEdge::MaxY);
    // AppKit does not promise to keep the picker alive while its menu is open; hold it until the next share.
    PICKER.with(|p| *p.borrow_mut() = Some(picker));
}

#[cfg(target_os = "macos")]
thread_local! {
    static PICKER: std::cell::RefCell<Option<objc2::rc::Retained<objc2_app_kit::NSSharingServicePicker>>> = const { std::cell::RefCell::new(None) };
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn title_then_body() {
        assert_eq!(share_text(Path::new("/n/Plan.md"), "hello"), "Plan\n\nhello");
    }

    #[test]
    fn keeps_body_that_has_the_title() {
        assert_eq!(share_text(Path::new("/n/Plan.md"), "\n# Plan\nhi"), "\n# Plan\nhi");
    }

    #[test]
    fn other_heading_still_gets_title() {
        assert_eq!(share_text(Path::new("Plan.md"), "# Other"), "Plan\n\n# Other");
    }
}
