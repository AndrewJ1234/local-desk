//! Screen-time recorder: every 5 s, one sample of the front app (and Chrome's site),
//! filtered by `sample::to_record`, added to today's totals. Privacy-critical.
use crate::browser;
use crate::habits::sample::{Sample, big_app_sample, project_name, to_record};
use crate::habits::{HabitsState, ScreenState, probe};
use crate::state::AppState;
use chrono::Local;
use std::time::Duration;
use tauri::{AppHandle, Manager};

const EVERY: Duration = Duration::from_secs(5);

pub fn start(app: AppHandle) {
    let me = std::process::id() as i32;
    std::thread::spawn(move || {
        loop {
            std::thread::sleep(EVERY);
            let paused = app
                .state::<AppState>()
                .settings
                .lock()
                .map(|s| s.screen_time_paused)
                .unwrap_or(true);
            if paused {
                continue;
            }
            let Some((bundle, name, pid)) = probe::frontmost_app() else {
                continue;
            };
            let sample = if pid == me {
                let ws = app.state::<ScreenState>();
                let ws = ws.workspace.lock().map(|w| w.clone()).unwrap_or_default();
                let shown = (ws == "Browser").then(|| {
                    browser::visible_tab(&app).map(|(id, url)| (browser::is_private(id), url))
                });
                let project = (ws == "Code")
                    .then(|| {
                        let st = app.state::<AppState>();
                        let s = st.settings.lock().ok()?;
                        s.project_dir.as_deref().and_then(project_name)
                    })
                    .flatten();
                let Some(s) = big_app_sample(&ws, shown.flatten(), project) else {
                    continue;
                };
                s
            } else {
                Sample {
                    app: name,
                    browser: probe::browser_tab(&bundle),
                    project: None,
                }
            };
            let Some((name, domain)) = to_record(&sample, probe::idle_seconds()) else {
                continue;
            };
            let st = app.state::<HabitsState>();
            if let Ok(Ok(db)) = st.db.lock().as_deref() {
                let secs = EVERY.as_secs() as u32;
                if let Err(e) =
                    db.add_usage(Local::now().date_naive(), &name, domain.as_deref(), secs)
                {
                    eprintln!("screen time: {e}");
                }
            }
        }
    });
}
