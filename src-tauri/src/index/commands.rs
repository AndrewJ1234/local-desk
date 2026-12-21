//! Read-only index commands for the main window. Paths from the UI pass the notes guard.
use crate::index::IndexState;
use crate::index::db::{Index, IndexError};
use crate::index::query::{self, Connections, DayCounts, Graph, Hit};
use crate::paths::{PathError, PathGuard, notes_dir};
use std::path::Path;
use tauri::{AppHandle, Manager};

/// `path` as a `/`-separated path relative to `notes`, if it lies inside it.
pub fn rel_in(notes: &Path, path: &Path) -> Result<String, IndexError> {
    let checked = PathGuard::new(vec![notes.to_path_buf()]).check(path)?;
    let root = notes.canonicalize().map_err(PathError::from)?;
    let rel = checked
        .strip_prefix(&root)
        .map_err(|_| PathError::OutsideAllowed)?;
    Ok(rel
        .components()
        .map(|c| c.as_os_str().to_string_lossy())
        .collect::<Vec<_>>()
        .join("/"))
}

fn with_index<T>(
    app: &AppHandle,
    f: impl FnOnce(&Index) -> Result<T, IndexError>,
) -> Result<T, IndexError> {
    app.try_state::<IndexState>()
        .ok_or_else(|| IndexError::Db("note index unavailable".into()))?
        .query(f)
}

#[tauri::command]
pub fn search_thoughts(
    app: AppHandle,
    query: String,
    from_ms: Option<i64>,
    to_ms: Option<i64>,
) -> Result<Vec<Hit>, IndexError> {
    let q = query::parse_query(&query);
    with_index(&app, |ix| {
        query::search(ix, &notes_dir(), &q, from_ms, to_ms)
    })
}

#[tauri::command]
pub fn note_connections(app: AppHandle, path: String) -> Result<Connections, IndexError> {
    let notes = notes_dir();
    let rel = rel_in(&notes, Path::new(&path))?;
    with_index(&app, |ix| query::connections(ix, &notes, &rel))
}

#[tauri::command]
pub fn thought_graph(app: AppHandle) -> Result<Graph, IndexError> {
    with_index(&app, |ix| query::graph(ix, &notes_dir()))
}

#[tauri::command]
pub fn subject_timeline(app: AppHandle, subject: String) -> Result<Vec<Hit>, IndexError> {
    let q = query::parse_query(&subject);
    with_index(&app, |ix| query::timeline(ix, &notes_dir(), &q))
}

#[tauri::command]
pub fn notes_with_text(app: AppHandle, text: String) -> Result<Vec<String>, IndexError> {
    with_index(&app, |ix| query::notes_containing(ix, &notes_dir(), &text))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rel_in_accepts_notes_and_rejects_outside() {
        let dir = tempfile::tempdir().unwrap();
        let notes = dir.path().join("notes");
        std::fs::create_dir_all(notes.join("people")).unwrap();
        std::fs::write(notes.join("people/Sam.md"), "x").unwrap();
        std::fs::write(dir.path().join("secret.md"), "x").unwrap();
        assert_eq!(
            rel_in(&notes, &notes.join("people/Sam.md")).unwrap(),
            "people/Sam.md"
        );
        assert!(matches!(
            rel_in(&notes, &dir.path().join("secret.md")),
            Err(IndexError::Path(PathError::OutsideAllowed))
        ));
        assert!(rel_in(&notes, &notes.join("../secret.md")).is_err());
    }
}

/// Captures and edited notes per local day, `from..=to` (YYYY-MM-DD). Reads the index only.
#[tauri::command]
pub fn review_counts(
    app: AppHandle,
    from: String,
    to: String,
) -> Result<Vec<DayCounts>, IndexError> {
    let day = |s: &str| crate::habits::parse_day(s).map_err(IndexError::Db);
    let (from, to) = (day(&from)?, day(&to)?);
    with_index(&app, |ix| query::day_counts(ix, from, to))
}
