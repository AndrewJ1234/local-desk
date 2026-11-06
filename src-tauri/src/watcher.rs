//! File watcher: emits `fs://changed` { paths } debounced 200 ms.
use notify::{Event, RecommendedWatcher, RecursiveMode, Watcher};
use serde::Serialize;
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::sync::mpsc;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager};

#[derive(Serialize, Clone)]
struct Changed {
    paths: Vec<String>,
}

#[derive(Default)]
pub struct Watchers {
    inner: Mutex<Option<RecommendedWatcher>>,
}

pub fn roots(notes: &Path, project: Option<&Path>) -> Vec<PathBuf> {
    let mut out = vec![notes.to_path_buf()];
    if let Some(p) = project {
        out.push(p.to_path_buf());
    }
    out
}

fn is_temp(p: &Path) -> bool {
    p.file_name()
        .and_then(|n| n.to_str())
        .is_some_and(|n| n.starts_with('.') && n.ends_with(".tmp"))
}

/// Replaces any existing watcher with one watching `roots`.
pub fn retarget(app: &AppHandle, roots: Vec<PathBuf>) -> notify::Result<()> {
    let watchers = app.state::<Watchers>();
    let mut guard = watchers.inner.lock().unwrap_or_else(|e| e.into_inner());
    let (tx, rx) = mpsc::channel::<PathBuf>();
    let mut watcher = notify::recommended_watcher(move |res: notify::Result<Event>| {
        if let Ok(ev) = res {
            for p in ev.paths {
                let _ = tx.send(p);
            }
        }
    })?;
    for root in &roots {
        watcher.watch(root, RecursiveMode::Recursive)?;
    }
    let handle = app.clone();
    std::thread::spawn(move || {
        while let Ok(first) = rx.recv() {
            let mut set = HashSet::from([first]);
            while let Ok(p) = rx.recv_timeout(Duration::from_millis(200)) {
                set.insert(p);
            }
            let paths: Vec<String> = set
                .into_iter()
                .filter(|p| !is_temp(p))
                .map(|p| p.to_string_lossy().into_owned())
                .collect();
            if !paths.is_empty() {
                let _ = handle.emit("fs://changed", Changed { paths });
            }
        }
    });
    *guard = Some(watcher);
    Ok(())
}
