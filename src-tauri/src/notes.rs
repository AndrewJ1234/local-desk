//! Guarded file commands. Privacy-critical: every path goes through `PathGuard::check`.
use crate::paths::{PathError, PathGuard, data_dir, notes_dir, validate_project_dir};
use crate::settings::{Settings, save_settings};
use crate::state::AppState;
use serde::Serialize;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;
use tauri::{AppHandle, State};

const MAX_READ_BYTES: u64 = 5 * 1024 * 1024;
pub(crate) const HIDDEN_DIRS: [&str; 3] = [".git", "node_modules", "target"];

#[derive(Serialize, Debug)]
pub struct Entry {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    pub modified_ms: u64,
}

#[derive(Serialize, Debug)]
pub struct NoteMeta {
    pub path: String,
    pub rel: String,
    pub modified_ms: u64,
}

fn modified_ms(m: &fs::Metadata) -> u64 {
    m.modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map_or(0, |d| d.as_millis() as u64)
}

pub fn list_dir_in(guard: &PathGuard, path: &Path) -> Result<Vec<Entry>, PathError> {
    let dir = guard.check(path)?;
    let mut out = Vec::new();
    for e in fs::read_dir(&dir)? {
        let e = e?;
        let name = e.file_name().to_string_lossy().into_owned();
        let md = e.metadata()?; // does not follow symlinks
        let is_dir = md.is_dir();
        if is_dir && HIDDEN_DIRS.contains(&name.as_str()) {
            continue;
        }
        out.push(Entry {
            path: e.path().to_string_lossy().into_owned(),
            name,
            is_dir,
            modified_ms: modified_ms(&md),
        });
    }
    out.sort_by(|a, b| b.is_dir.cmp(&a.is_dir).then_with(|| a.name.cmp(&b.name)));
    Ok(out)
}

/// Names of the real folders directly under `notes`, sorted; hidden folders, the attachments
/// folder and symlinks are left out (so empty folders still show in the Notes home).
pub fn list_notes_folders_in(notes: &Path) -> Result<Vec<String>, PathError> {
    let mut out = Vec::new();
    for e in fs::read_dir(notes)? {
        let e = e?;
        let name = e.file_name().to_string_lossy().into_owned();
        if e.file_type()?.is_dir() && !name.starts_with('.') && name != crate::attachments::DIR {
            out.push(name);
        }
    }
    out.sort_by_key(|n| n.to_lowercase());
    Ok(out)
}

#[tauri::command]
pub fn list_notes_folders(state: State<AppState>) -> Result<Vec<String>, PathError> {
    let notes = state.guard()?.check(&notes_dir())?;
    list_notes_folders_in(&notes)
}

pub fn list_notes_in(notes: &Path) -> Result<Vec<NoteMeta>, PathError> {
    fn walk(root: &Path, dir: &Path, out: &mut Vec<NoteMeta>) -> Result<(), PathError> {
        for e in fs::read_dir(dir)? {
            let e = e?;
            let md = e.metadata()?; // symlinks are neither dirs nor files here: skipped
            let p = e.path();
            if md.is_dir() {
                walk(root, &p, out)?;
            } else if md.is_file() && p.extension().is_some_and(|x| x == "md") {
                let rel = p.strip_prefix(root).unwrap_or(&p);
                out.push(NoteMeta {
                    path: p.to_string_lossy().into_owned(),
                    rel: rel
                        .components()
                        .map(|c| c.as_os_str().to_string_lossy())
                        .collect::<Vec<_>>()
                        .join("/"),
                    modified_ms: modified_ms(&md),
                });
            }
        }
        Ok(())
    }
    let mut out = Vec::new();
    walk(notes, notes, &mut out)?;
    out.sort_by(|a, b| a.rel.cmp(&b.rel));
    Ok(out)
}

pub fn read_text_in(guard: &PathGuard, path: &Path) -> Result<String, PathError> {
    let p = guard.check(path)?;
    let meta = match fs::metadata(&p) {
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Err(PathError::NotFound),
        other => other?,
    };
    if meta.len() > MAX_READ_BYTES {
        return Err(PathError::Forbidden("file too large".into()));
    }
    String::from_utf8(fs::read(&p)?).map_err(|_| PathError::Forbidden("not a text file".into()))
}

/// Guard-free: callers must have checked `path`. Writes a sibling temp file, then renames.
pub fn write_atomic(path: &Path, content: &str) -> Result<(), PathError> {
    let name = path
        .file_name()
        .ok_or_else(|| PathError::Forbidden("no file name".into()))?;
    let tmp = path.with_file_name(format!(".{}.tmp", name.to_string_lossy()));
    let res = (|| -> std::io::Result<()> {
        // A planted symlink at `tmp` must not be followed: remove the link, then create_new.
        let _ = fs::remove_file(&tmp);
        let mut f = fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&tmp)?;
        // Keep the original's mode (e.g. a script's execute bit) across the rename.
        if let Ok(md) = fs::metadata(path) {
            f.set_permissions(md.permissions())?;
        }
        f.write_all(content.as_bytes())?;
        f.sync_all()?;
        fs::rename(&tmp, path)
    })();
    if res.is_err() {
        let _ = fs::remove_file(&tmp);
    }
    Ok(res?)
}

pub fn write_text_in(guard: &PathGuard, path: &Path, content: &str) -> Result<(), PathError> {
    write_atomic(&guard.check(path)?, content)
}

pub fn create_note_in(guard: &PathGuard, notes: &Path, name: &str) -> Result<PathBuf, PathError> {
    create_note_at(guard, notes, name)
}

/// A folder name is one plain part: not empty, no `/` or `..`, and not hidden (no leading `.`).
fn plain_folder(name: &str) -> Result<(), PathError> {
    if name.is_empty() || name.contains('/') || name.contains("..") || name.starts_with('.') {
        return Err(PathError::Forbidden("A folder name cannot be empty, hidden, or contain / or ..".into()));
    }
    Ok(())
}

/// New empty note inside one existing folder directly under `notes`. The guard resolves the
/// folder first, so a symlink that leaves the notes folder is refused.
pub fn create_note_in_folder(guard: &PathGuard, notes: &Path, folder: &str, name: &str) -> Result<PathBuf, PathError> {
    plain_folder(folder)?;
    let dir = guard.check(&notes.join(folder))?;
    if !dir.is_dir() {
        return Err(PathError::Forbidden("That folder does not exist.".into()));
    }
    create_note_at(guard, &dir, name)
}

/// New empty folder directly under `notes`; refuses an existing one.
pub fn create_notes_folder_in(guard: &PathGuard, notes: &Path, name: &str) -> Result<PathBuf, PathError> {
    plain_folder(name)?;
    let p = guard.check(&notes.join(name))?;
    fs::create_dir(&p).map_err(|e| {
        if e.kind() == std::io::ErrorKind::AlreadyExists {
            PathError::Forbidden("A folder with this name already exists.".into())
        } else {
            e.into()
        }
    })?;
    Ok(p)
}

fn create_note_at(guard: &PathGuard, dir: &Path, name: &str) -> Result<PathBuf, PathError> {
    if name.is_empty() || name.contains('/') || name.contains("..") {
        return Err(PathError::Forbidden("A note name cannot be empty or contain / or ..".into()));
    }
    let p = guard.check(&dir.join(format!("{name}.md")))?;
    fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&p)
        .map_err(|e| {
            if e.kind() == std::io::ErrorKind::AlreadyExists {
                PathError::Forbidden("A note with this name already exists.".into())
            } else {
                e.into()
            }
        })?;
    Ok(p)
}

/// Creates an empty file at `rel` (e.g. `src/util.ts`) inside the project folder, making missing
/// folders. Only plain names joined by `/` are taken: no empty, `.` or `..` part (so no absolute
/// path or trailing `/`). The guard holds the project folder alone, so a symlink out of it is refused.
pub fn create_project_file_in(project: &Path, rel: &str) -> Result<PathBuf, PathError> {
    if rel.split('/').any(|part| matches!(part, "" | "." | "..")) {
        return Err(PathError::Forbidden("Not a valid file name.".into()));
    }
    let p = PathGuard::new(vec![project.to_path_buf()]).check(&project.join(rel))?;
    if let Some(dir) = p.parent() {
        fs::create_dir_all(dir)?;
    }
    fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&p)
        .map_err(|e| {
            if e.kind() == std::io::ErrorKind::AlreadyExists {
                PathError::Forbidden("A file with this name already exists.".into())
            } else {
                e.into()
            }
        })?;
    Ok(p)
}

/// The canonical path of a note that may go to the Trash: an existing `.md` file inside `notes`.
/// Only the notes folder is allowed, so files in the project folder are never deleted from here.
pub fn note_to_trash(notes: &Path, path: &Path) -> Result<PathBuf, PathError> {
    let p = PathGuard::new(vec![notes.to_path_buf()]).check(path)?;
    let meta = fs::symlink_metadata(&p).map_err(|_| PathError::NotFound)?;
    let is_md = p.extension().is_some_and(|e| e.eq_ignore_ascii_case("md"));
    if !meta.is_file() || !is_md {
        return Err(PathError::Forbidden(
            "only a note (.md file) can be deleted".into(),
        ));
    }
    Ok(p)
}

/// Moves `p` to the macOS Trash, so the owner can put it back from Finder.
fn move_to_trash(p: &Path) -> Result<(), PathError> {
    use objc2_foundation::{NSFileManager, NSString, NSURL};
    let url = NSURL::fileURLWithPath(&NSString::from_str(&p.to_string_lossy()));
    NSFileManager::defaultManager()
        .trashItemAtURL_resultingItemURL_error(&url, None)
        .map_err(|e| PathError::Io(e.localizedDescription().to_string()))
}

#[tauri::command]
pub fn get_settings(state: State<AppState>) -> Result<crate::settings::Settings, PathError> {
    Ok(state
        .settings
        .lock()
        .map_err(|_| PathError::Io("settings lock poisoned".into()))?
        .clone())
}

/// Validates, saves, and only then updates the in-memory settings.
pub fn set_project_dir_in(
    settings: &mut Settings,
    settings_file: &Path,
    dir: &Path,
    home: &Path,
    data: &Path,
) -> Result<PathBuf, PathError> {
    let dir = validate_project_dir(dir, home, data)?;
    let mut next = settings.clone();
    next.project_dir = Some(dir.clone());
    save_settings(settings_file, &next)?;
    *settings = next;
    Ok(dir)
}

#[tauri::command]
pub fn set_project_dir(
    app: AppHandle,
    state: State<AppState>,
    path: String,
) -> Result<String, PathError> {
    let home = PathBuf::from(
        std::env::var_os("HOME").ok_or_else(|| PathError::Io("HOME is not set".into()))?,
    );
    let dir = {
        let mut s = state
            .settings
            .lock()
            .map_err(|_| PathError::Io("settings lock poisoned".into()))?;
        set_project_dir_in(
            &mut s,
            &state.settings_file,
            Path::new(&path),
            &home,
            &data_dir(),
        )?
    };
    let _ = crate::watcher::retarget(&app, crate::watcher::roots(&notes_dir(), Some(&dir)));
    Ok(dir.to_string_lossy().into_owned())
}

#[tauri::command]
pub fn list_dir(state: State<AppState>, path: String) -> Result<Vec<Entry>, PathError> {
    list_dir_in(&state.guard()?, Path::new(&path))
}

#[tauri::command]
pub fn list_notes(state: State<AppState>) -> Result<Vec<NoteMeta>, PathError> {
    let notes = state.guard()?.check(&notes_dir())?;
    list_notes_in(&notes)
}

#[tauri::command]
pub fn read_text(state: State<AppState>, path: String) -> Result<String, PathError> {
    read_text_in(&state.guard()?, Path::new(&path))
}

/// The editor's save: files in the notes folder keep a version first; code-project files do not.
pub fn write_note_or_file(
    notes: &Path,
    guard: &PathGuard,
    path: &Path,
    content: &str,
) -> Result<(), PathError> {
    let p = guard.check(path)?;
    match notes.canonicalize() {
        Ok(n) if p.starts_with(&n) => {
            crate::history::save(notes, &p, content, crate::history::Who::Editor)
        }
        _ => write_atomic(&p, content),
    }
}

#[tauri::command]
pub fn write_text(state: State<AppState>, path: String, content: String) -> Result<(), PathError> {
    write_note_or_file(&notes_dir(), &state.guard()?, Path::new(&path), &content)
}

#[tauri::command]
pub fn create_note(state: State<AppState>, name: String) -> Result<String, PathError> {
    let p = create_note_in(&state.guard()?, &notes_dir(), &name)?;
    Ok(p.to_string_lossy().into_owned())
}

#[tauri::command]
pub fn create_note_in_notes_folder(state: State<AppState>, folder: String, name: String) -> Result<String, PathError> {
    let p = create_note_in_folder(&state.guard()?, &notes_dir(), &folder, &name)?;
    Ok(p.to_string_lossy().into_owned())
}

#[tauri::command]
pub fn create_notes_folder(state: State<AppState>, name: String) -> Result<(), PathError> {
    create_notes_folder_in(&state.guard()?, &notes_dir(), &name).map(drop)
}

/// New file in the open code project (settings' project folder); never the notes or data folder.
#[tauri::command]
pub fn create_project_file(state: State<AppState>, rel: String) -> Result<String, PathError> {
    let project = state
        .settings
        .lock()
        .map_err(|_| PathError::Io("settings lock poisoned".into()))?
        .project_dir
        .clone()
        .ok_or_else(|| PathError::Forbidden("No project is open.".into()))?;
    Ok(create_project_file_in(&project, &rel)?.to_string_lossy().into_owned())
}

#[tauri::command]
pub fn trash_note(path: String) -> Result<(), PathError> {
    move_to_trash(&note_to_trash(&notes_dir(), Path::new(&path))?)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::settings::load_settings;
    use std::os::unix::fs::PermissionsExt;

    fn setup() -> (tempfile::TempDir, PathBuf, PathGuard) {
        let t = tempfile::tempdir().unwrap();
        let notes = t.path().join("notes");
        fs::create_dir_all(&notes).unwrap();
        let notes = notes.canonicalize().unwrap();
        let g = PathGuard::new(vec![notes.clone()]);
        (t, notes, g)
    }

    #[test]
    fn editor_write_outside_notes_no_history() {
        let (t, n, _g) = setup();
        let code = t.path().join("code");
        fs::create_dir_all(&code).unwrap();
        let code = code.canonicalize().unwrap();
        let g = PathGuard::new(vec![n.clone(), code.clone()]);
        let f = code.join("README.md");
        fs::write(&f, "one").unwrap();
        write_note_or_file(&n, &g, &f, "two").unwrap();
        assert_eq!(fs::read_to_string(&f).unwrap(), "two");
        assert!(!t.path().join("history").exists());
        let note = n.join("a.md");
        fs::write(&note, "one").unwrap();
        write_note_or_file(&n, &g, &note, "two").unwrap();
        assert_eq!(crate::history::list_in(&n, &note).unwrap().len(), 1);
    }

    #[test]
    fn read_rejects_outside_guard() {
        let (t, _n, g) = setup();
        let f = t.path().join("secret.txt");
        fs::write(&f, "x").unwrap();
        assert!(matches!(
            read_text_in(&g, &f),
            Err(PathError::OutsideAllowed)
        ));
    }

    #[test]
    fn read_rejects_non_utf8() {
        let (_t, n, g) = setup();
        let f = n.join("bin.md");
        fs::write(&f, [0xff, 0xfe, 0x00]).unwrap();
        assert!(
            matches!(read_text_in(&g, &f), Err(PathError::Forbidden(m)) if m == "not a text file")
        );
    }

    #[test]
    fn read_rejects_over_5mb() {
        let (_t, n, g) = setup();
        let f = n.join("big.md");
        fs::write(&f, vec![b'a'; 5 * 1024 * 1024 + 1]).unwrap();
        assert!(
            matches!(read_text_in(&g, &f), Err(PathError::Forbidden(m)) if m == "file too large")
        );
    }

    #[test]
    fn read_missing_is_not_found() {
        let (_t, notes, g) = setup();
        assert!(matches!(
            read_text_in(&g, &notes.join("nope.md")),
            Err(PathError::NotFound)
        ));
    }

    #[test]
    fn read_ok() {
        let (_t, n, g) = setup();
        let f = n.join("a.md");
        fs::write(&f, "héllo").unwrap();
        assert_eq!(read_text_in(&g, &f).unwrap(), "héllo");
    }

    #[test]
    fn write_is_atomic_and_preserves_on_error() {
        let (_t, n, g) = setup();
        let f = n.join("a.md");
        write_text_in(&g, &f, "one").unwrap();
        write_text_in(&g, &f, "two").unwrap();
        assert_eq!(fs::read_to_string(&f).unwrap(), "two");
        assert!(!n.join(".a.md.tmp").exists());

        fs::set_permissions(&n, fs::Permissions::from_mode(0o555)).unwrap();
        let r = write_text_in(&g, &f, "three");
        fs::set_permissions(&n, fs::Permissions::from_mode(0o755)).unwrap();
        assert!(r.is_err());
        assert_eq!(fs::read_to_string(&f).unwrap(), "two");
    }

    #[test]
    fn write_keeps_existing_file_mode() {
        let (_t, n, g) = setup();
        let f = n.join("run.sh");
        fs::write(&f, "#!/bin/sh\n").unwrap();
        fs::set_permissions(&f, fs::Permissions::from_mode(0o755)).unwrap();
        write_text_in(&g, &f, "#!/bin/sh\necho hi\n").unwrap();
        assert_eq!(
            fs::metadata(&f).unwrap().permissions().mode() & 0o777,
            0o755
        );
    }

    #[test]
    fn write_does_not_follow_planted_tmp_symlink() {
        let (t, n, g) = setup();
        let outside = t.path().join("outside.txt");
        fs::write(&outside, "untouched").unwrap();
        std::os::unix::fs::symlink(&outside, n.join(".a.md.tmp")).unwrap();
        let f = n.join("a.md");
        write_text_in(&g, &f, "new").unwrap();
        assert_eq!(fs::read_to_string(&outside).unwrap(), "untouched");
        assert_eq!(fs::read_to_string(&f).unwrap(), "new");
        assert!(!f.symlink_metadata().unwrap().file_type().is_symlink());
    }

    #[test]
    fn set_project_dir_saves_and_updates() {
        let t = tempfile::tempdir().unwrap();
        let home = t.path().join("home");
        let data = home.join("big-app-data");
        let proj = home.join("code/app");
        fs::create_dir_all(&data).unwrap();
        fs::create_dir_all(&proj).unwrap();
        let file = t.path().join("cfg/settings.json");
        let mut s = Settings::default();
        let got = set_project_dir_in(&mut s, &file, &proj, &home, &data).unwrap();
        assert_eq!(got, proj.canonicalize().unwrap());
        assert_eq!(s.project_dir, Some(got.clone()));
        assert_eq!(load_settings(&file).project_dir, Some(got));
    }

    #[test]
    fn set_project_dir_rejection_changes_nothing() {
        let t = tempfile::tempdir().unwrap();
        let home = t.path().join("home");
        let data = home.join("big-app-data");
        fs::create_dir_all(&data).unwrap();
        let file = t.path().join("cfg/settings.json");
        let mut s = Settings::default();
        let r = set_project_dir_in(&mut s, &file, &home, &home, &data);
        assert!(matches!(r, Err(PathError::Forbidden(_))));
        assert_eq!(s, Settings::default());
        assert!(!file.exists());
    }

    #[test]
    fn write_rejects_outside_guard() {
        let (t, _n, g) = setup();
        let f = t.path().join("x.md");
        assert!(matches!(
            write_text_in(&g, &f, "x"),
            Err(PathError::OutsideAllowed)
        ));
        assert!(!f.exists());
    }

    #[test]
    fn trash_accepts_only_notes() {
        let (t, n, _g) = setup();
        fs::create_dir_all(n.join("daily")).unwrap();
        fs::write(n.join("daily/2026-11-15.md"), "x").unwrap();
        fs::write(n.join("Idea.MD"), "x").unwrap();
        assert_eq!(
            note_to_trash(&n, &n.join("daily/2026-11-15.md")).unwrap(),
            n.join("daily/2026-11-15.md")
        );
        assert!(note_to_trash(&n, &n.join("Idea.MD")).is_ok());

        // Outside the notes folder (a project file, a traversal, a symlink out): refused.
        let outside = t.path().join("project/main.md");
        fs::create_dir_all(outside.parent().unwrap()).unwrap();
        fs::write(&outside, "code").unwrap();
        std::os::unix::fs::symlink(&outside, n.join("link.md")).unwrap();
        for p in [
            outside.clone(),
            n.join("../project/main.md"),
            n.join("link.md"),
        ] {
            assert!(
                matches!(note_to_trash(&n, &p), Err(PathError::OutsideAllowed)),
                "{p:?}"
            );
        }

        // Not a note: other file types, folders, missing files.
        fs::write(n.join("photo.png"), "x").unwrap();
        assert!(matches!(
            note_to_trash(&n, &n.join("photo.png")),
            Err(PathError::Forbidden(_))
        ));
        assert!(matches!(
            note_to_trash(&n, &n.join("daily")),
            Err(PathError::Forbidden(_))
        ));
        assert!(matches!(
            note_to_trash(&n, &n),
            Err(PathError::Forbidden(_))
        ));
        assert!(matches!(
            note_to_trash(&n, &n.join("gone.md")),
            Err(PathError::NotFound)
        ));
        assert!(outside.exists());
    }

    #[test]
    fn create_note_rejects_traversal() {
        let (_t, n, g) = setup();
        for bad in ["../x", "a/b", "..", "", "a..b"] {
            assert!(create_note_in(&g, &n, bad).is_err(), "{bad:?}");
        }
    }

    #[test]
    fn create_note_in_folder_makes_note_inside_that_folder_only() {
        let (_t, n, g) = setup();
        fs::create_dir(n.join("Symptoms")).unwrap();
        let p = create_note_in_folder(&g, &n, "Symptoms", "Dec 19").unwrap();
        assert_eq!(p, n.join("Symptoms/Dec 19.md"));
        assert!(p.is_file());
        // Never overwrites.
        fs::write(&p, "keep").unwrap();
        assert!(create_note_in_folder(&g, &n, "Symptoms", "Dec 19").is_err());
        assert_eq!(fs::read_to_string(&p).unwrap(), "keep");
    }

    #[test]
    fn create_note_in_folder_rejects_bad_folder_or_name() {
        let (t, n, g) = setup();
        fs::create_dir(n.join("ok")).unwrap();
        fs::create_dir(n.join(".hidden")).unwrap();
        // A folder that is not a plain existing name directly under notes.
        for folder in ["", "..", "../x", "ok/sub", "/etc", ".hidden", "missing"] {
            assert!(create_note_in_folder(&g, &n, folder, "x").is_err(), "{folder:?}");
        }
        for name in ["../x", "a/b", "..", "", "a..b"] {
            assert!(create_note_in_folder(&g, &n, "ok", name).is_err(), "{name:?}");
        }
        // A symlinked folder that leads outside notes is refused; nothing is written there.
        let outside = t.path().join("outside");
        fs::create_dir(&outside).unwrap();
        std::os::unix::fs::symlink(&outside, n.join("escape")).unwrap();
        assert!(create_note_in_folder(&g, &n, "escape", "x").is_err());
        assert!(fs::read_dir(&outside).unwrap().next().is_none());
        // A file is not a folder.
        fs::write(n.join("file.md"), "x").unwrap();
        assert!(create_note_in_folder(&g, &n, "file.md", "x").is_err());
    }

    #[test]
    fn list_notes_folders_lists_real_visible_folders_only() {
        let (t, n, _g) = setup();
        for d in ["Symptoms", "daily", ".git", "attachments"] {
            fs::create_dir(n.join(d)).unwrap();
        }
        fs::write(n.join("top.md"), "x").unwrap();
        std::os::unix::fs::symlink(t.path(), n.join("link")).unwrap();
        assert_eq!(list_notes_folders_in(&n).unwrap(), ["daily", "Symptoms"]);
    }

    #[test]
    fn create_notes_folder_makes_one_plain_folder() {
        let (t, n, g) = setup();
        let p = create_notes_folder_in(&g, &n, "Symptoms").unwrap();
        assert_eq!(p, n.join("Symptoms"));
        assert!(p.is_dir());
        assert!(create_notes_folder_in(&g, &n, "Symptoms").is_err(), "existing folder");
        for bad in ["", "..", "../x", "a/b", "/abs", ".hidden", "a..b"] {
            assert!(create_notes_folder_in(&g, &n, bad).is_err(), "{bad:?}");
        }
        assert!(!t.path().join("x").exists());
    }

    #[test]
    fn create_note_rejects_existing() {
        let (_t, n, g) = setup();
        let p = create_note_in(&g, &n, "idea").unwrap();
        assert_eq!(p, n.join("idea.md"));
        fs::write(&p, "keep").unwrap();
        assert!(create_note_in(&g, &n, "idea").is_err());
        assert_eq!(fs::read_to_string(&p).unwrap(), "keep");
    }

    #[test]
    fn create_project_file_makes_empty_file_and_folders() {
        let (_t, proj, _g) = setup();
        let p = create_project_file_in(&proj, "src/new/a.ts").unwrap();
        assert_eq!(p, proj.join("src/new/a.ts"));
        assert_eq!(fs::read_to_string(&p).unwrap(), "");
        fs::write(&p, "keep").unwrap();
        assert!(create_project_file_in(&proj, "src/new/a.ts").is_err());
        assert_eq!(fs::read_to_string(&p).unwrap(), "keep");
    }

    #[test]
    fn create_project_file_stays_inside_project() {
        let (t, proj, _g) = setup();
        std::os::unix::fs::symlink(t.path(), proj.join("out")).unwrap();
        for bad in ["", "/etc/x", "../x", "a/../../x", "out/x", "a//", ".", "a/.", "a/./b", "./x", "a//b"] {
            assert!(create_project_file_in(&proj, bad).is_err(), "{bad:?}");
        }
        assert!(!t.path().join("x").exists());
    }

    #[test]
    fn list_dir_hides_noise_dirs() {
        let (_t, n, g) = setup();
        for d in [".git", "node_modules", "target", "src"] {
            fs::create_dir(n.join(d)).unwrap();
        }
        fs::write(n.join("b.md"), "").unwrap();
        fs::write(n.join("a.md"), "").unwrap();
        let names: Vec<_> = list_dir_in(&g, &n)
            .unwrap()
            .into_iter()
            .map(|e| e.name)
            .collect();
        assert_eq!(names, ["src", "a.md", "b.md"]);
    }

    #[test]
    fn list_notes_is_recursive_md_only_with_rel() {
        let (_t, n, _g) = setup();
        fs::create_dir_all(n.join("daily")).unwrap();
        fs::write(n.join("daily/2026-11-05.md"), "").unwrap();
        fs::write(n.join("a.md"), "").unwrap();
        fs::write(n.join("c.txt"), "").unwrap();
        let rels: Vec<_> = list_notes_in(&n)
            .unwrap()
            .into_iter()
            .map(|m| m.rel)
            .collect();
        assert_eq!(rels, ["a.md", "daily/2026-11-05.md"]);
    }
}
