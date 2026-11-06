use crate::paths::{PathError, PathGuard, notes_dir};
use crate::settings::Settings;
use std::path::PathBuf;
use std::sync::Mutex;

pub struct AppState {
    pub settings: Mutex<Settings>,
    pub settings_file: PathBuf,
}

impl AppState {
    /// Guard over the notes folder plus the project folder, if set.
    /// Build only after `ensure_data_dirs` has run (missing roots are dropped).
    pub fn guard(&self) -> Result<PathGuard, PathError> {
        let s = self
            .settings
            .lock()
            .map_err(|_| PathError::Io("settings lock poisoned".into()))?;
        let mut roots = vec![notes_dir()];
        roots.extend(s.project_dir.clone());
        Ok(PathGuard::new(roots))
    }
}
