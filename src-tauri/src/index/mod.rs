//! The note index: notes → thoughts → SQLite, kept in sync with the notes folder.
pub mod commands;
pub mod db;
pub mod parse;
pub mod query;
pub mod similar;
pub mod sync;
pub mod thoughts;

use crate::paths;
use db::{Index, IndexError};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, mpsc};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Listener, Manager};

pub struct IndexState {
    index: Mutex<Index>,
    ready: AtomicBool,
}

impl IndexState {
    pub fn new(index: Index) -> Self {
        Self {
            index: Mutex::new(index),
            ready: AtomicBool::new(false),
        }
    }

    pub fn mark_ready(&self) {
        self.ready.store(true, Ordering::Release);
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, Index> {
        self.index.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// Runs a read query once the first sync has finished; until then `Indexing`.
    pub fn query<T>(
        &self,
        f: impl FnOnce(&Index) -> Result<T, IndexError>,
    ) -> Result<T, IndexError> {
        if !self.ready.load(Ordering::Acquire) {
            return Err(IndexError::Indexing);
        }
        f(&self.lock())
    }
}

/// Opens the index, syncs it once in the background, then re-syncs after every
/// `fs://changed` burst. Emits `index://changed` when the index changed.
pub fn start(app: &AppHandle) -> Result<(), IndexError> {
    let ix = Index::open(&sync::index_path(&paths::data_dir()))?;
    app.manage(IndexState::new(ix));
    let (tx, rx) = mpsc::channel::<()>();
    app.listen_any("fs://changed", move |_| {
        let _ = tx.send(());
    });
    let handle = app.clone();
    std::thread::spawn(move || {
        let notes = paths::notes_dir();
        let run = || {
            let state = handle.state::<IndexState>();
            sync::sync_all(&mut state.lock(), &notes)
        };
        let first = run();
        handle.state::<IndexState>().mark_ready();
        if first.is_ok() {
            let _ = handle.emit("index://changed", ());
        }
        while rx.recv().is_ok() {
            while rx.recv_timeout(Duration::from_millis(200)).is_ok() {}
            if matches!(run(), Ok(true)) {
                let _ = handle.emit("index://changed", ());
            }
        }
    });
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn queries_wait_for_the_first_sync() {
        let state = IndexState::new(Index::open_in_memory().unwrap());
        assert!(matches!(state.query(|_| Ok(())), Err(IndexError::Indexing)));
        state.mark_ready();
        assert!(state.query(|_| Ok(())).is_ok());
    }
}
