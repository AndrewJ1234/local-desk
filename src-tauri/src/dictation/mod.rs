//! Voice dictation: model download, microphone capture, on-device Whisper transcription.
pub mod audio;
pub mod model;
pub mod transcribe;

use crate::settings::{parse_nudge_time, save_settings};
use crate::state::AppState;
use model::ModelStatus;
use std::path::PathBuf;
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::{AppHandle, Emitter, Manager, State};

/// Download progress while a download runs; `cancel` stops it.
#[derive(Default)]
pub struct ModelState {
    progress: Mutex<Option<(u64, u64)>>,
    cancel: AtomicBool,
}

pub fn app_data(app: &AppHandle) -> Result<PathBuf, String> {
    app.path().app_data_dir().map_err(|e| e.to_string())
}

#[derive(serde::Serialize, Clone)]
struct Done {
    ok: bool,
    error: Option<String>,
}

#[tauri::command]
pub fn model_status(app: AppHandle, st: State<ModelState>) -> Result<ModelStatus, String> {
    if let Some((done, total)) = *st.progress.lock().map_err(|e| e.to_string())? {
        return Ok(ModelStatus::Downloading { done, total });
    }
    Ok(match model::ready_model(&app_data(&app)?) {
        Some(_) => ModelStatus::Ready,
        None => ModelStatus::Missing,
    })
}

/// Starts the owner-requested download on a background thread.
/// Emits `model://progress {done,total}` and finally `model://done {ok,error}`.
#[tauri::command]
pub fn model_download(app: AppHandle, st: State<ModelState>) -> Result<(), String> {
    {
        let mut p = st.progress.lock().map_err(|e| e.to_string())?;
        if p.is_some() {
            return Err("a download is already running".into());
        }
        *p = Some((0, model::SIZE));
    }
    st.cancel.store(false, Ordering::Relaxed);
    let dir = app_data(&app)?;
    std::thread::spawn(move || {
        let st = app.state::<ModelState>();
        let mut last = 0u64;
        let r = model::download(&dir, &st.cancel, |done, total| {
            if let Ok(mut p) = st.progress.lock() {
                *p = Some((done, total));
            }
            if done - last >= 1 << 20 || done == total {
                last = done;
                let _ = app.emit_to("main", "model://progress", (done, total));
            }
        });
        if let Ok(mut p) = st.progress.lock() {
            *p = None;
        }
        let done = Done {
            ok: r.is_ok(),
            error: r.err(),
        };
        let _ = app.emit_to("main", "model://done", done);
    });
    Ok(())
}

#[tauri::command]
pub fn model_cancel(st: State<ModelState>) {
    st.cancel.store(true, Ordering::Relaxed);
}

#[tauri::command]
pub fn model_delete(app: AppHandle) -> Result<(), String> {
    model::delete(&app_data(&app)?).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn set_dictation_shortcut(state: State<AppState>, accel: String) -> Result<(), String> {
    if accel.trim().is_empty() {
        return Err("shortcut is empty".into());
    }
    let mut s = state.settings.lock().map_err(|e| e.to_string())?;
    s.dictation_shortcut = accel.trim().to_string();
    save_settings(&state.settings_file, &s).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn set_nudge(state: State<AppState>, enabled: bool, time: String) -> Result<(), String> {
    if parse_nudge_time(&time).is_none() {
        return Err("time must be HH:MM, for example 21:00".into());
    }
    let mut s = state.settings.lock().map_err(|e| e.to_string())?;
    s.nudge_enabled = enabled;
    s.nudge_time = time;
    save_settings(&state.settings_file, &s).map_err(|e| e.to_string())
}
