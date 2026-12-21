//! App zoom (⌘= / ⌘− / ⌘0). Only the calling UI webview is zoomed; browser-pane webviews have no
//! IPC and keep their own zoom. Touches no data and opens no network path.
use tauri::WebviewWindow;

pub const MIN: f64 = 0.5;
pub const MAX: f64 = 3.0;

/// A zoom factor inside MIN..=MAX; NaN falls back to 1.0.
pub fn clamp(f: f64) -> f64 {
    if f.is_nan() { 1.0 } else { f.clamp(MIN, MAX) }
}

#[tauri::command]
pub fn set_zoom(window: WebviewWindow, factor: f64) -> Result<(), String> {
    window.set_zoom(clamp(factor)).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn clamps_to_range() {
        assert_eq!(clamp(1.25), 1.25);
        assert_eq!(clamp(0.0), MIN);
        assert_eq!(clamp(99.0), MAX);
        assert_eq!(clamp(-1.0), MIN);
        assert_eq!(clamp(f64::NAN), 1.0);
        assert_eq!(clamp(f64::INFINITY), MAX);
    }
}
