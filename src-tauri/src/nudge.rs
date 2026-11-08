//! Daily journal nudge: one macOS notification at the owner's chosen time, skipped when today's
//! daily page already has text. No catch-up nudge for a time that passed before launch.
use crate::settings::parse_nudge_time;
use crate::state::AppState;
use chrono::{Local, NaiveDate, NaiveDateTime, NaiveTime};
use std::path::Path;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager};

const CHECK_EVERY: Duration = Duration::from_secs(30);
const TITLE: &str = "big-app";
const BODY: &str = "Got 2 minutes? Tell me about your day.";

pub fn should_nudge(
    now: NaiveDateTime,
    launched: NaiveDateTime,
    enabled: bool,
    at: (u32, u32),
    last: Option<NaiveDate>,
    page_has_text: bool,
) -> bool {
    let Some(time) = NaiveTime::from_hms_opt(at.0, at.1, 0) else {
        return false;
    };
    let due = now.date().and_time(time);
    enabled && now >= due && due > launched && last != Some(now.date()) && !page_has_text
}

pub fn page_has_text(path: &Path) -> bool {
    std::fs::read_to_string(path).is_ok_and(|s| !s.trim().is_empty())
}

/// Background timer. On click: show the main window and tell it to open today's page and dictate.
pub fn start(app: AppHandle) {
    let launched = Local::now().naive_local();
    std::thread::spawn(move || {
        let _ = mac_notification_sys::set_application(&app.config().identifier);
        let mut last: Option<NaiveDate> = None;
        loop {
            std::thread::sleep(CHECK_EVERY);
            let (enabled, time) = match app.state::<AppState>().settings.lock() {
                Ok(s) => (s.nudge_enabled, s.nudge_time.clone()),
                Err(_) => continue,
            };
            let Some(at) = parse_nudge_time(&time) else {
                continue;
            };
            let now = Local::now().naive_local();
            let page = crate::daily::daily_path(&crate::paths::notes_dir(), now.date());
            if !should_nudge(now, launched, enabled, at, last, page_has_text(&page)) {
                continue;
            }
            last = Some(now.date());
            let app = app.clone();
            // `send` blocks until the notification is clicked or dismissed.
            std::thread::spawn(move || {
                let r = mac_notification_sys::Notification::new()
                    .title(TITLE)
                    .message(BODY)
                    .wait_for_click(true)
                    .send();
                if let Ok(mac_notification_sys::NotificationResponse::Click) = r {
                    crate::tray::show_main(&app);
                    let _ = app.emit_to("main", "nudge://open", ());
                }
            });
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    fn t(h: u32, m: u32) -> NaiveDateTime {
        NaiveDate::from_ymd_opt(2026, 11, 7).unwrap().and_hms_opt(h, m, 0).unwrap()
    }
    const AT: (u32, u32) = (21, 0);

    #[test]
    fn fires_at_the_set_time() {
        assert!(should_nudge(t(21, 0), t(9, 0), true, AT, None, false));
        assert!(should_nudge(t(22, 15), t(9, 0), true, AT, None, false));
        assert!(!should_nudge(t(20, 59), t(9, 0), true, AT, None, false));
    }

    #[test]
    fn skipped_cases() {
        assert!(!should_nudge(t(21, 0), t(9, 0), false, AT, None, false), "off");
        let today = t(0, 0).date();
        assert!(!should_nudge(t(21, 5), t(9, 0), true, AT, Some(today), false), "already sent");
        assert!(!should_nudge(t(21, 0), t(9, 0), true, AT, None, true), "page has text");
        assert!(!should_nudge(t(21, 31), t(21, 30), true, AT, None, false), "time passed before launch");
    }

    #[test]
    fn launched_yesterday_still_fires_today() {
        let yesterday = t(10, 0) - chrono::Duration::days(1);
        let last = Some(yesterday.date());
        assert!(should_nudge(t(21, 0), yesterday, true, AT, last, false));
    }

    #[test]
    fn page_text_detection() {
        let d = tempfile::tempdir().unwrap();
        let p = d.path().join("2026-11-07.md");
        assert!(!page_has_text(&p));
        std::fs::write(&p, "  \n").unwrap();
        assert!(!page_has_text(&p));
        std::fs::write(&p, "# Title").unwrap();
        assert!(page_has_text(&p));
    }
}
