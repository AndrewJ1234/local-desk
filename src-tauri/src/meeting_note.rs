//! Opens or creates `<notes>/meetings/YYYY-MM-DD <title>.md` for a calendar event.
//! Privacy-critical: writes under the notes folder, so the target must stay inside it.
use crate::notes::write_atomic;
use crate::paths::{PathError, notes_dir};
use crate::state::AppState;
use std::fs;
use std::path::{Path, PathBuf};
use tauri::State;

fn valid_date(d: &str) -> bool {
    let b = d.as_bytes();
    b.len() == 10
        && b.iter()
            .enumerate()
            .all(|(i, c)| if i == 4 || i == 7 { *c == b'-' } else { c.is_ascii_digit() })
}

pub fn meeting_note_in(notes: &Path, date: &str, title: &str) -> Result<PathBuf, PathError> {
    if !valid_date(date) {
        return Err(PathError::Forbidden("date must be YYYY-MM-DD".into()));
    }
    let title = title.trim();
    if title.is_empty() {
        return Err(PathError::Forbidden("event title is empty".into()));
    }
    let file_title: String = title
        .chars()
        .map(|c| if c.is_control() || "/:\\*?\"<>|".contains(c) { '-' } else { c })
        .take(80)
        .collect();
    // One line, so a multi-line title cannot add front-matter keys.
    let event: String = title.chars().map(|c| if c.is_control() { ' ' } else { c }).collect();

    let dir = notes.join("meetings");
    fs::create_dir_all(&dir)?;
    let dir = fs::canonicalize(&dir)?;
    if !dir.starts_with(fs::canonicalize(notes)?) {
        return Err(PathError::OutsideAllowed);
    }
    let path = dir.join(format!("{date} {}.md", file_title.trim_end()));
    match fs::symlink_metadata(&path) {
        Ok(m) if m.is_file() => Ok(path),
        Ok(_) => Err(PathError::Forbidden("not a regular file".into())),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
            write_atomic(
                &path,
                &format!("---\ndate: {date}\nevent: {event}\ntype: meeting\n---\n"),
            )?;
            Ok(path)
        }
        Err(e) => Err(e.into()),
    }
}

#[tauri::command]
pub fn meeting_note(state: State<AppState>, date: String, title: String) -> Result<String, PathError> {
    let notes = state.guard()?.check(&notes_dir())?;
    Ok(meeting_note_in(&notes, &date, &title)?.to_string_lossy().into_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn name(p: &Path) -> String {
        p.file_name().unwrap().to_string_lossy().into_owned()
    }

    #[test]
    fn creates_with_front_matter() {
        let t = tempfile::tempdir().unwrap();
        let p = meeting_note_in(t.path(), "2026-12-07", "Standup").unwrap();
        assert!(p.ends_with("meetings/2026-12-07 Standup.md"));
        assert_eq!(
            fs::read_to_string(p).unwrap(),
            "---\ndate: 2026-12-07\nevent: Standup\ntype: meeting\n---\n"
        );
    }

    #[test]
    fn sanitizes_title() {
        let t = tempfile::tempdir().unwrap();
        let p = meeting_note_in(t.path(), "2026-12-07", "Q1: plan/review?").unwrap();
        assert_eq!(name(&p), "2026-12-07 Q1- plan-review-.md");
    }

    #[test]
    fn trims_to_80_chars() {
        let t = tempfile::tempdir().unwrap();
        let p = meeting_note_in(t.path(), "2026-12-07", &"a".repeat(120)).unwrap();
        assert_eq!(name(&p), format!("2026-12-07 {}.md", "a".repeat(80)));
    }

    #[test]
    fn reuses_existing_file() {
        let t = tempfile::tempdir().unwrap();
        let p = meeting_note_in(t.path(), "2026-12-07", "Standup").unwrap();
        fs::write(&p, "edited").unwrap();
        assert_eq!(meeting_note_in(t.path(), "2026-12-07", "Standup").unwrap(), p);
        assert_eq!(fs::read_to_string(p).unwrap(), "edited");
    }

    #[test]
    fn rejects_bad_date() {
        let t = tempfile::tempdir().unwrap();
        assert!(meeting_note_in(t.path(), "12/07", "x").is_err());
        assert!(meeting_note_in(t.path(), "2026-12-0a", "x").is_err());
    }

    #[test]
    fn empty_title_rejected() {
        let t = tempfile::tempdir().unwrap();
        assert!(meeting_note_in(t.path(), "2026-12-07", "  ").is_err());
    }

    #[test]
    fn newline_title_cannot_add_front_matter() {
        let t = tempfile::tempdir().unwrap();
        let p = meeting_note_in(t.path(), "2026-12-07", "a\ntype: x").unwrap();
        assert_eq!(name(&p), "2026-12-07 a-type- x.md");
        assert!(fs::read_to_string(p).unwrap().contains("event: a type: x\n"));
    }

    #[test]
    fn symlinked_meetings_dir_outside_notes_rejected() {
        let t = tempfile::tempdir().unwrap();
        let notes = t.path().join("notes");
        let out = t.path().join("out");
        fs::create_dir_all(&notes).unwrap();
        fs::create_dir_all(&out).unwrap();
        std::os::unix::fs::symlink(&out, notes.join("meetings")).unwrap();
        assert!(meeting_note_in(&notes, "2026-12-07", "x").is_err());
        assert_eq!(fs::read_dir(&out).unwrap().count(), 0);
    }
}
