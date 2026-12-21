//! Note history: before a note is overwritten, its old text is kept as a version file under
//! `<data>/history/` (a sibling of `notes/`, never inside it). Privacy-critical: data-folder
//! file I/O, local only.
use crate::notes::write_atomic;
use crate::paths::{PathError, notes_dir};
use chrono::{Duration, Local, NaiveDateTime};
use serde::Serialize;
use std::fs;
use std::io;
use std::path::{Component, Path, PathBuf};

const ID_FORMAT: &str = "%Y%m%dT%H%M%S%3f";
const KEEP_NEWEST: usize = 50;
const KEEP_DAYS: i64 = 30;
const EDITOR_THROTTLE_MIN: i64 = 10;

#[derive(Clone, Copy)]
pub enum Who {
    Editor,
    Daily,
    Review,
    Restore,
}

impl Who {
    pub fn tag(&self) -> &'static str {
        match self {
            Who::Editor => "editor",
            Who::Daily => "daily",
            Who::Review => "review",
            Who::Restore => "restore",
        }
    }
}

#[derive(Serialize)]
pub struct Version {
    pub id: String,
    pub who: String,
    pub at: String,
}

pub fn history_dir(notes: &Path) -> Option<PathBuf> {
    Some(notes.parent()?.join("history"))
}

/// Path of `path` relative to the notes folder; `path` may not exist yet.
fn rel_in(notes: &Path, path: &Path) -> Result<PathBuf, PathError> {
    if path.components().any(|c| c == Component::ParentDir) {
        return Err(PathError::Forbidden("path cannot contain ..".into()));
    }
    if path.extension().and_then(|e| e.to_str()) != Some("md") {
        return Err(PathError::Forbidden("only .md notes have history".into()));
    }
    let name = path.file_name().ok_or(PathError::OutsideAllowed)?;
    let parent = path
        .parent()
        .ok_or(PathError::OutsideAllowed)?
        .canonicalize()?;
    let notes = notes.canonicalize()?;
    let full = parent.join(name);
    // A symlinked note must not pull in text from outside notes.
    let real = match full.canonicalize() {
        Ok(r) => r,
        Err(e) if e.kind() == io::ErrorKind::NotFound && full.symlink_metadata().is_err() => {
            full.clone()
        }
        Err(e) => return Err(e.into()),
    };
    if !real.starts_with(&notes) {
        return Err(PathError::OutsideAllowed);
    }
    full.strip_prefix(&notes)
        .map(Path::to_path_buf)
        .map_err(|_| PathError::OutsideAllowed)
}

fn versions_dir(notes: &Path, rel: &Path) -> Result<PathBuf, PathError> {
    Ok(history_dir(notes)
        .ok_or(PathError::OutsideAllowed)?
        .join(rel))
}

/// `YYYYMMDDTHHMMSSmmm__<who>`: 8 digits, T, 9 digits, `__`, lowercase letters.
fn valid_id(id: &str) -> bool {
    let b = id.as_bytes();
    b.len() > 20
        && b[..8].iter().all(u8::is_ascii_digit)
        && b[8] == b'T'
        && b[9..18].iter().all(u8::is_ascii_digit)
        && &b[18..20] == b"__"
        && b[20..].iter().all(u8::is_ascii_lowercase)
}

fn parse_id(id: &str) -> Option<NaiveDateTime> {
    NaiveDateTime::parse_from_str(id.get(..18)?, ID_FORMAT).ok()
}

/// Version ids in `dir`, newest first.
fn ids_in(dir: &Path) -> io::Result<Vec<String>> {
    let rd = match fs::read_dir(dir) {
        Ok(r) => r,
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(e) => return Err(e),
    };
    let mut ids: Vec<String> = rd
        .filter_map(|e| {
            e.ok()?
                .file_name()
                .to_str()?
                .strip_suffix(".md")
                .map(String::from)
        })
        .filter(|id| valid_id(id))
        .collect();
    ids.sort_unstable_by(|a, b| b.cmp(a));
    Ok(ids)
}

/// Keeps the newest 50, plus the newest per calendar day within the last 30 days.
fn prune(dir: &Path, now: NaiveDateTime) -> io::Result<()> {
    let ids = ids_in(dir)?;
    let cutoff = now - Duration::days(KEEP_DAYS);
    let mut days: Vec<_> = ids
        .iter()
        .take(KEEP_NEWEST)
        .filter_map(|i| parse_id(i))
        .map(|t| t.date())
        .collect();
    for id in ids.iter().skip(KEEP_NEWEST) {
        let keep = parse_id(id).is_some_and(|t| {
            let fresh = t >= cutoff && !days.contains(&t.date());
            if fresh {
                days.push(t.date());
            }
            fresh
        });
        if !keep {
            fs::remove_file(dir.join(format!("{id}.md")))?;
        }
    }
    Ok(())
}

/// Keeps the text now in `path` as a version, if it exists and differs from `new_text`.
/// Returns whether a version was written.
pub fn snapshot_at(
    notes: &Path,
    path: &Path,
    new_text: &str,
    who: Who,
    now: NaiveDateTime,
) -> io::Result<bool> {
    let Ok(rel) = rel_in(notes, path) else {
        return Ok(false);
    };
    let old = match fs::read_to_string(path) {
        Ok(s) => s,
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(false),
        Err(e) => return Err(e),
    };
    if old == new_text {
        return Ok(false);
    }
    let dir = versions_dir(notes, &rel).map_err(|e| io::Error::other(e.to_string()))?;
    // ponytail: ids sort by wall-clock time. If the clock goes backwards the throttle holds
    // back (newest id looks recent) and retention may misorder; a monotonic counter would fix it.
    if matches!(who, Who::Editor) {
        let recent = ids_in(&dir)?
            .first()
            .and_then(|i| parse_id(i))
            .is_some_and(|t| now - t < Duration::minutes(EDITOR_THROTTLE_MIN));
        if recent {
            return Ok(false);
        }
    }
    fs::create_dir_all(&dir)?;
    let id = format!("{}__{}", now.format(ID_FORMAT), who.tag());
    write_atomic(&dir.join(format!("{id}.md")), &old)
        .map_err(|e| io::Error::other(e.to_string()))?;
    prune(&dir, now)?;
    Ok(true)
}

/// Snapshot (never blocks the save), then write.
pub fn save(notes: &Path, path: &Path, text: &str, who: Who) -> Result<(), PathError> {
    if let Err(e) = snapshot_at(notes, path, text, who, Local::now().naive_local()) {
        eprintln!("note history: could not keep a version ({e})");
    }
    write_atomic(path, text)
}

pub fn list_in(notes: &Path, path: &Path) -> Result<Vec<Version>, PathError> {
    let dir = versions_dir(notes, &rel_in(notes, path)?)?;
    Ok(ids_in(&dir)?
        .into_iter()
        .filter_map(|id| {
            let at = parse_id(&id)?.format("%Y-%m-%dT%H:%M:%S").to_string();
            let who = id[20..].to_string();
            Some(Version { id, who, at })
        })
        .collect())
}

pub fn read_in(notes: &Path, path: &Path, id: &str) -> Result<String, PathError> {
    if !valid_id(id) {
        return Err(PathError::Forbidden("bad version id".into()));
    }
    let file = versions_dir(notes, &rel_in(notes, path)?)?.join(format!("{id}.md"));
    match fs::read_to_string(file) {
        Err(e) if e.kind() == io::ErrorKind::NotFound => Err(PathError::NotFound),
        other => Ok(other?),
    }
}

pub fn restore_in(notes: &Path, path: &Path, id: &str) -> Result<(), PathError> {
    let text = read_in(notes, path, id)?;
    save(notes, path, &text, Who::Restore)
}

#[tauri::command]
pub fn history_list(path: String) -> Result<Vec<Version>, PathError> {
    list_in(&notes_dir(), Path::new(&path))
}

#[tauri::command]
pub fn history_read(path: String, id: String) -> Result<String, PathError> {
    read_in(&notes_dir(), Path::new(&path), &id)
}

#[tauri::command]
pub fn history_restore(path: String, id: String) -> Result<(), PathError> {
    restore_in(&notes_dir(), Path::new(&path), &id)
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::NaiveDate;

    fn setup() -> (tempfile::TempDir, PathBuf) {
        let t = tempfile::tempdir().unwrap();
        let notes = t.path().join("notes");
        fs::create_dir_all(&notes).unwrap();
        (t, notes)
    }

    fn at(d: u32, h: u32, m: u32) -> NaiveDateTime {
        NaiveDate::from_ymd_opt(2026, 12, d)
            .unwrap()
            .and_hms_opt(h, m, 0)
            .unwrap()
    }

    #[test]
    fn snapshot_keeps_old_text() {
        let (_t, notes) = setup();
        let a = notes.join("a.md");
        fs::write(&a, "one").unwrap();
        save(&notes, &a, "two", Who::Review).unwrap();
        let v = list_in(&notes, &a).unwrap();
        assert_eq!(v.len(), 1);
        assert_eq!(v[0].who, "review");
        assert_eq!(read_in(&notes, &a, &v[0].id).unwrap(), "one");
        assert_eq!(fs::read_to_string(&a).unwrap(), "two");
    }

    #[test]
    fn new_file_and_same_text_make_no_version() {
        let (_t, notes) = setup();
        let a = notes.join("a.md");
        save(&notes, &a, "one", Who::Editor).unwrap();
        save(&notes, &a, "one", Who::Review).unwrap();
        assert!(list_in(&notes, &a).unwrap().is_empty());
    }

    #[test]
    fn outside_notes_never_snapshots() {
        let (t, notes) = setup();
        let code = t.path().join("code");
        fs::create_dir_all(&code).unwrap();
        let f = code.join("a.md");
        fs::write(&f, "one").unwrap();
        save(&notes, &f, "two", Who::Review).unwrap();
        assert_eq!(fs::read_to_string(&f).unwrap(), "two");
        assert!(!t.path().join("history").exists());
    }

    #[test]
    fn history_dir_is_sibling_of_notes() {
        let (t, notes) = setup();
        let a = notes.join("a.md");
        fs::write(&a, "one").unwrap();
        save(&notes, &a, "two", Who::Review).unwrap();
        assert_eq!(history_dir(&notes).unwrap(), t.path().join("history"));
        assert!(t.path().join("history/a.md").is_dir());
        assert!(!notes.join("history").exists());
    }

    #[test]
    fn editor_throttle() {
        let (_t, notes) = setup();
        let a = notes.join("a.md");
        let step = |text: &str, who, when| {
            let made = snapshot_at(&notes, &a, text, who, when).unwrap();
            fs::write(&a, text).unwrap();
            made
        };
        fs::write(&a, "v0").unwrap();
        assert!(step("v1", Who::Editor, at(20, 10, 0)));
        assert!(!step("v2", Who::Editor, at(20, 10, 5)));
        assert!(step("v3", Who::Editor, at(20, 10, 11)));
        assert!(step("v4", Who::Review, at(20, 10, 12)));
        assert_eq!(list_in(&notes, &a).unwrap().len(), 3);
    }

    #[test]
    fn retention() {
        let (_t, notes) = setup();
        let a = notes.join("a.md");
        fs::write(&a, "now").unwrap();
        let now = at(20, 12, 0);
        let dir = versions_dir(&notes, Path::new("a.md")).unwrap();
        fs::create_dir_all(&dir).unwrap();
        let mk = |t: NaiveDateTime| {
            fs::write(dir.join(format!("{}__review.md", t.format(ID_FORMAT))), "x").unwrap();
        };
        for i in 0..60 {
            mk(now - Duration::minutes(i));
        }
        for d in [5, 6, 7] {
            mk(now - Duration::days(d));
            mk(now - Duration::days(d) - Duration::hours(1));
        }
        mk(now - Duration::days(40));
        assert!(snapshot_at(&notes, &a, "new", Who::Review, now + Duration::minutes(1)).unwrap());
        // 50 newest (incl. the new one) + 3 old days.
        assert_eq!(ids_in(&dir).unwrap().len(), 53);
        assert!(
            ids_in(&dir)
                .unwrap()
                .iter()
                .all(|i| parse_id(i).unwrap() > now - Duration::days(30))
        );
    }

    #[test]
    fn bad_id_refused() {
        let (t, notes) = setup();
        let a = notes.join("a.md");
        let dir = t.path().join("history/a.md");
        fs::create_dir_all(&dir).unwrap();
        // Real files exist for these ids, so only the id check can refuse them.
        for id in ["20261220T104233120__Edit", "20261220T104233120__edit2"] {
            fs::write(dir.join(format!("{id}.md")), "x").unwrap();
        }
        for id in [
            "../x",
            "20261220T104233120__Edit",
            "20261220T104233120__edit2",
            "20261220T104233120\u{20ac}x",
            "20261220T10423312\u{20ac}__x",
            "",
        ] {
            assert!(read_in(&notes, &a, id).is_err(), "{id}");
        }
    }

    #[test]
    fn dotdot_path_refused() {
        let (t, notes) = setup();
        let secret = t.path().join("secret.md");
        fs::write(&secret, "secret").unwrap();
        let p = notes.join("../secret.md");
        assert!(list_in(&notes, &p).is_err());
        assert!(read_in(&notes, &p, "20261220T104233120__review").is_err());
        assert!(snapshot_at(&notes, &p, "new", Who::Review, at(20, 10, 0)).is_ok_and(|made| !made));
        assert!(!t.path().join("history").exists());
        save(&notes, &p, "new", Who::Review).unwrap();
        assert!(!t.path().join("history").exists());
    }

    #[test]
    fn failed_snapshot_still_saves() {
        let (t, notes) = setup();
        let a = notes.join("a.md");
        fs::write(&a, "one").unwrap();
        fs::write(t.path().join("history"), "not a folder").unwrap();
        assert!(snapshot_at(&notes, &a, "two", Who::Review, at(20, 10, 0)).is_err());
        save(&notes, &a, "two", Who::Review).unwrap();
        assert_eq!(fs::read_to_string(&a).unwrap(), "two");
    }

    #[test]
    fn symlink_out_of_notes_gets_no_history() {
        let (t, notes) = setup();
        let outside = t.path().join("outside.md");
        fs::write(&outside, "private").unwrap();
        let link = notes.join("x.md");
        std::os::unix::fs::symlink(&outside, &link).unwrap();
        assert!(!snapshot_at(&notes, &link, "new", Who::Review, at(20, 10, 0)).unwrap());
        assert!(!t.path().join("history").exists());
        assert!(list_in(&notes, &link).is_err());
        assert!(read_in(&notes, &link, "20261220T104233120__review").is_err());
    }

    #[test]
    fn restore_is_undoable() {
        let (_t, notes) = setup();
        let a = notes.join("a.md");
        fs::write(&a, "one").unwrap();
        save(&notes, &a, "two", Who::Review).unwrap();
        let id = list_in(&notes, &a).unwrap()[0].id.clone();
        restore_in(&notes, &a, &id).unwrap();
        assert_eq!(fs::read_to_string(&a).unwrap(), "one");
        let v = list_in(&notes, &a).unwrap();
        assert_eq!(v[0].who, "restore");
        assert_eq!(read_in(&notes, &a, &v[0].id).unwrap(), "two");
    }
}
