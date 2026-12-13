//! Voice dictation: model download, microphone capture, on-device Whisper transcription.
pub mod audio;
pub mod mic_access;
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

/// Settings → Privacy & access: shows the macOS "allow microphone" prompt if it was never
/// answered; otherwise opens System Settings at Microphone (a fixed local URL; no network).
#[tauri::command(async)]
pub fn mic_open_settings() -> Result<(), String> {
    if mic_access::status() == mic_access::Mic::NotDetermined {
        mic_access::request();
        return Ok(());
    }
    std::process::Command::new("/usr/bin/open")
        .arg("x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone")
        .spawn()
        .map(drop)
        .map_err(|e| e.to_string())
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

// ---- Dictation sessions -------------------------------------------------------------------

use std::path::Path;
use std::sync::Arc;
use std::sync::mpsc;
use std::time::Duration;
use transcribe::{Engine, FORCE_S, MARGIN_S, split_stable};

const TICK: Duration = Duration::from_secs(1);
const SILENCE_RMS: f32 = 0.01;
const SILENCE_STOP_S: f32 = 60.0;
const HZ: f32 = audio::WHISPER_HZ as f32;

/// One session at a time. `stop` is set while a session runs; the Whisper engine is loaded once.
#[derive(Default)]
pub struct Dictation {
    stop: Mutex<Option<mpsc::Sender<()>>>,
    engine: Arc<Mutex<Option<Engine>>>,
}

pub fn check_can_start(model: Option<&Path>, running: bool) -> Result<(), &'static str> {
    if running {
        return Err("already-running");
    }
    model.map(|_| ()).ok_or("no-model")
}

#[derive(serde::Serialize, Clone)]
struct Stopped {
    reason: &'static str,
    message: Option<String>,
}

/// Starts recording. Returns once the microphone is open (or with its error).
/// Emits `dictation://partial` (text), `dictation://final` (text), `dictation://stopped`.
/// `async`: the first call loads Whisper (seconds); a plain command would block the main thread.
#[tauri::command(async)]
pub fn dictation_start(app: AppHandle, st: State<Dictation>) -> Result<(), String> {
    // Ask before loading Whisper (seconds), so the macOS prompt shows on the click itself.
    // Before the lock: a stop must not wait on the prompt.
    if mic_access::request() != mic_access::Mic::Granted {
        return Err(audio::MIC_DENIED.into());
    }
    let mut stop = st.stop.lock().map_err(|e| e.to_string())?;
    let model = model::ready_model(&app_data(&app)?);
    check_can_start(model.as_deref(), stop.is_some())?;
    let model = model.expect("checked above");
    let (stop_tx, stop_rx) = mpsc::channel();
    let (ready_tx, ready_rx) = mpsc::channel();
    let engine = st.engine.clone();
    let app2 = app.clone();
    std::thread::spawn(move || {
        let result = session(&app2, &model, &engine, stop_rx, ready_tx);
        let stopped = match result {
            Ok(reason) => Stopped { reason, message: None },
            Err(e) => Stopped { reason: "error", message: Some(e) },
        };
        if let Ok(mut s) = app2.state::<Dictation>().stop.lock() {
            *s = None;
        }
        let _ = app2.emit_to("main", "dictation://stopped", stopped);
    });
    match ready_rx.recv() {
        Ok(Ok(())) => {
            *stop = Some(stop_tx);
            Ok(())
        }
        Ok(Err(e)) => Err(e),
        Err(_) => Err("dictation failed to start".into()),
    }
}

/// Stops recording; the remaining text arrives as one last `final`, then `stopped`.
/// `async`: it can wait on the lock that a starting session holds.
#[tauri::command(async)]
pub fn dictation_stop(st: State<Dictation>) -> Result<(), String> {
    if let Some(tx) = st.stop.lock().map_err(|e| e.to_string())?.as_ref() {
        let _ = tx.send(());
    }
    Ok(())
}

fn session(
    app: &AppHandle,
    model: &Path,
    engine: &Mutex<Option<Engine>>,
    stop: mpsc::Receiver<()>,
    ready: mpsc::Sender<Result<(), String>>,
) -> Result<&'static str, String> {
    let mut engine = engine.lock().map_err(|e| e.to_string())?;
    if engine.is_none() {
        match Engine::new(model) {
            Ok(e) => *engine = Some(e),
            Err(e) => {
                let _ = ready.send(Err(format!("Could not load the dictation model: {e}")));
                return Ok("error");
            }
        }
    }
    let engine = engine.as_mut().expect("loaded above");
    let rec = match audio::Recorder::start() {
        Ok(r) => r,
        Err(e) => {
            let _ = ready.send(Err(e));
            return Ok("error");
        }
    };
    let _ = ready.send(Ok(()));
    let emit = |ev: &str, text: &str| {
        let _ = app.emit_to("main", ev, text);
    };
    let mut buf: Vec<f32> = Vec::new();
    let mut silent_s = 0.0f32;
    let mut heard_anything = false;
    let mut elapsed_s = 0.0f32;
    let reason = loop {
        let stopped = !matches!(stop.recv_timeout(TICK), Err(mpsc::RecvTimeoutError::Timeout));
        let chunk = rec.take();
        let chunk_s = chunk.len() as f32 / HZ;
        elapsed_s += chunk_s;
        heard_anything |= chunk.iter().any(|&s| s != 0.0);
        silent_s = if audio::rms(&chunk) < SILENCE_RMS { silent_s + chunk_s } else { 0.0 };
        buf.extend(chunk);
        if stopped {
            break "user";
        }
        // macOS delivers pure zeros when microphone access is denied.
        if !heard_anything && elapsed_s >= 2.0 {
            return Err(audio::MIC_DENIED.into());
        }
        if silent_s >= SILENCE_STOP_S {
            break "silence";
        }
        if buf.len() < HZ as usize {
            continue;
        }
        let segs = engine.run(&buf)?;
        let (stable, drop_s, partial) = split_stable(&segs, buf.len() as f32 / HZ, MARGIN_S, FORCE_S);
        if !stable.is_empty() {
            emit("dictation://final", &stable);
            buf.drain(..((drop_s * HZ) as usize).min(buf.len()));
        }
        emit("dictation://partial", &partial);
    };
    drop(rec);
    if buf.len() > (HZ * 0.3) as usize {
        let segs = engine.run(&buf)?;
        let rest = transcribe::all_text(&segs);
        if !rest.is_empty() {
            emit("dictation://final", &rest);
        }
    }
    emit("dictation://partial", "");
    Ok(reason)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn start_needs_a_model_and_no_running_session() {
        let m = Path::new("/m.bin");
        assert_eq!(check_can_start(None, false), Err("no-model"));
        assert_eq!(check_can_start(Some(m), true), Err("already-running"));
        assert_eq!(check_can_start(None, true), Err("already-running"));
        assert_eq!(check_can_start(Some(m), false), Ok(()));
    }
}
