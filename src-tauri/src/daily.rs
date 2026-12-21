//! Daily-note capture. Privacy-critical: writes only to `notes/daily/YYYY-MM-DD.md`,
//! a path built here from `notes_dir()` and the clock -- no caller-supplied path.
use crate::history::{Who, save};
use crate::paths::{PathError, notes_dir};
use chrono::{Local, NaiveDate, NaiveDateTime, NaiveTime};
use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::Emitter;

const HEADING: &str = "## Captured";

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Capture {
    pub time: String,
    pub text: String,
    pub line: usize, // 1-based
}

pub fn daily_path(notes: &Path, date: NaiveDate) -> PathBuf {
    notes
        .join("daily")
        .join(format!("{}.md", date.format("%Y-%m-%d")))
}

fn title(date: NaiveDate) -> String {
    date.format("# %A, %B %-d, %Y").to_string()
}

fn is_section_start(line: &str) -> bool {
    line.starts_with("## ") || line.starts_with("# ")
}

/// Returns `None` for blank text. Everything outside the inserted lines is left byte-for-byte.
pub fn append_capture(
    existing: Option<&str>,
    date: NaiveDate,
    time: NaiveTime,
    text: &str,
) -> Option<String> {
    let text = text.trim();
    if text.is_empty() {
        return None;
    }
    let mut s = match existing {
        Some(e) => e.to_string(),
        None => format!("{}\n\n{HEADING}\n", title(date)),
    };
    // (start offset, content without newline) of each line
    let mut lines = Vec::new();
    let mut off = 0;
    for l in s.split_inclusive('\n') {
        lines.push((off, l.strip_suffix('\n').unwrap_or(l)));
        off += l.len();
    }
    let at = match lines.iter().position(|(_, l)| *l == HEADING) {
        None => {
            if !s.ends_with('\n') {
                s.push('\n');
            }
            s.push_str(&format!("\n{HEADING}\n"));
            s.len()
        }
        Some(h) => {
            // Insert after the section's last non-blank line (keeps trailing blank lines before the next section).
            let end = lines[h + 1..]
                .iter()
                .position(|(_, l)| is_section_start(l))
                .map_or(lines.len(), |i| h + 1 + i);
            let last = (h..end)
                .rev()
                .find(|&i| h == i || !lines[i].1.trim().is_empty())
                .unwrap();
            lines.get(last + 1).map_or(s.len(), |(o, _)| *o)
        }
    };
    let mut block = String::new();
    if at > 0 && !s[..at].ends_with('\n') {
        block.push('\n'); // last line had no trailing newline
    }
    let mut it = text.lines();
    block.push_str(&format!(
        "- {} {}\n",
        time.format("%H:%M"),
        it.next().unwrap_or("")
    ));
    for l in it {
        block.push_str(&format!("  {l}\n"));
    }
    s.insert_str(at, &block);
    Some(s)
}

fn entry_time(line: &str) -> Option<&str> {
    let b = line.as_bytes();
    let ok = b.len() >= 8
        && b.starts_with(b"- ")
        && b[2..4].iter().all(u8::is_ascii_digit)
        && b[4] == b':'
        && b[5..7].iter().all(u8::is_ascii_digit)
        && b[7] == b' ';
    ok.then(|| &line[2..7])
}

pub fn parse_captures(content: &str) -> Vec<Capture> {
    let mut out: Vec<Capture> = Vec::new();
    let mut in_section = false;
    let mut open = false; // may the next indented line continue the last capture?
    for (i, line) in content.lines().enumerate() {
        if is_section_start(line) {
            in_section = line == HEADING;
            open = false;
        } else if !in_section {
        } else if let Some(t) = entry_time(line) {
            out.push(Capture {
                time: t.into(),
                text: line[8..].into(),
                line: i + 1,
            });
            open = true;
        } else if let (true, Some(rest), Some(c)) = (open, line.strip_prefix("  "), out.last_mut())
        {
            c.text.push('\n');
            c.text.push_str(rest);
        } else {
            open = false;
        }
    }
    out
}

/// Testable core of `capture`: read, append, atomic write. Blank text touches nothing.
pub fn capture_in(
    notes: &Path,
    now: NaiveDateTime,
    text: &str,
) -> Result<Option<Capture>, PathError> {
    if text.trim().is_empty() {
        return Ok(None);
    }
    let path = daily_path(notes, now.date());
    let existing = match fs::read_to_string(&path) {
        Ok(s) => Some(s),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => None,
        Err(e) => return Err(e.into()),
    };
    let Some(next) = append_capture(existing.as_deref(), now.date(), now.time(), text) else {
        return Ok(None);
    };
    fs::create_dir_all(path.parent().unwrap())?;
    save(notes, &path, &next, Who::Daily)?;
    Ok(parse_captures(&next).pop())
}

pub fn captures_in(notes: &Path, date: NaiveDate) -> Result<Vec<Capture>, PathError> {
    match fs::read_to_string(daily_path(notes, date)) {
        Ok(s) => Ok(parse_captures(&s)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Vec::new()),
        Err(e) => Err(e.into()),
    }
}

/// Today's page path. Never creates the file: an empty page is made only when the owner
/// writes (spec step 2 §8.1: no empty daily files).
pub fn today_path_in(notes: &Path, date: NaiveDate) -> Result<PathBuf, PathError> {
    Ok(daily_path(notes, date))
}

// Serializes read-modify-write so two quick captures cannot drop one another.
static CAPTURE_LOCK: Mutex<()> = Mutex::new(());

// "Today" is computed per call, never cached: the app can stay open across midnight.
#[tauri::command]
pub fn capture(app: tauri::AppHandle, text: String) -> Result<Option<Capture>, PathError> {
    let _g = CAPTURE_LOCK
        .lock()
        .map_err(|_| PathError::Io("capture lock poisoned".into()))?;
    let c = capture_in(&notes_dir(), Local::now().naive_local(), &text)?;
    if let Some(c) = &c {
        let _ = app.emit("daily://changed", c);
    }
    Ok(c)
}

#[tauri::command]
pub fn today_captures() -> Result<Vec<Capture>, PathError> {
    captures_in(&notes_dir(), Local::now().date_naive())
}

#[tauri::command]
pub fn today_path() -> Result<String, PathError> {
    Ok(today_path_in(&notes_dir(), Local::now().date_naive())?
        .to_string_lossy()
        .into_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn d() -> NaiveDate {
        NaiveDate::from_ymd_opt(2026, 11, 5).unwrap()
    }
    fn t(h: u32, m: u32) -> NaiveTime {
        NaiveTime::from_hms_opt(h, m, 0).unwrap()
    }

    #[test]
    fn creates_file_with_title_and_heading() {
        assert_eq!(
            append_capture(None, d(), t(9, 12), "idea").unwrap(),
            "# Thursday, November 5, 2026\n\n## Captured\n- 09:12 idea\n"
        );
    }

    #[test]
    fn appends_under_existing_heading() {
        let one = append_capture(None, d(), t(9, 12), "idea").unwrap();
        let two = append_capture(Some(&one), d(), t(9, 30), "more").unwrap();
        assert_eq!(two, format!("{one}- 09:30 more\n"));
    }

    #[test]
    fn inserts_before_next_section() {
        let ex = "# T\n\n## Captured\n- 08:00 a\n\n## Notes\nkeep  me\n";
        assert_eq!(
            append_capture(Some(ex), d(), t(9, 0), "b").unwrap(),
            "# T\n\n## Captured\n- 08:00 a\n- 09:00 b\n\n## Notes\nkeep  me\n"
        );
    }

    #[test]
    fn recreates_heading_if_deleted() {
        assert_eq!(
            append_capture(Some("# T\nbody"), d(), t(9, 0), "x").unwrap(),
            "# T\nbody\n\n## Captured\n- 09:00 x\n"
        );
    }

    #[test]
    fn preserves_rest_byte_for_byte() {
        let before = "# T \n\n\n  odd\t spacing  \n\n## Captured\n- 08:00 a\n tail   ";
        let after = "## Notes\n  x  ";
        let ex = format!("{before}\n{after}");
        let out = append_capture(Some(&ex), d(), t(9, 0), "b").unwrap();
        assert_eq!(out, format!("{before}\n- 09:00 b\n{after}"));
        let ex2 = "x  \n## Captured\n- 08:00 a  "; // no trailing newline
        assert_eq!(
            append_capture(Some(ex2), d(), t(9, 0), "b").unwrap(),
            format!("{ex2}\n- 09:00 b\n")
        );
    }

    #[test]
    fn blank_capture_returns_none() {
        assert_eq!(append_capture(None, d(), t(9, 0), ""), None);
        assert_eq!(append_capture(Some("x"), d(), t(9, 0), "  \n "), None);
    }

    #[test]
    fn multiline_and_markdown_lookalike_is_one_capture() {
        let text = "## Captured\n- 10:00 fake";
        let out = append_capture(None, d(), t(9, 12), text).unwrap();
        let caps = parse_captures(&out);
        assert_eq!(caps.len(), 1);
        assert_eq!(caps[0].text, text);
        // and a second capture still lands under the real heading
        let out2 = append_capture(Some(&out), d(), t(9, 13), "next").unwrap();
        assert_eq!(parse_captures(&out2).len(), 2);
    }

    #[test]
    fn parse_captures_reads_times_and_lines() {
        let c = "# T\n\n## Captured\n- 09:12 one\n  cont\n- 10:05 two\nstray\n  not cont\n\n## Notes\n- 11:00 ignored\n";
        assert_eq!(
            parse_captures(c),
            vec![
                Capture {
                    time: "09:12".into(),
                    text: "one\ncont".into(),
                    line: 4
                },
                Capture {
                    time: "10:05".into(),
                    text: "two".into(),
                    line: 6
                },
            ]
        );
    }

    #[test]
    fn daily_path_uses_capture_date() {
        let p = daily_path(
            Path::new("/n"),
            NaiveDate::from_ymd_opt(2026, 11, 6).unwrap(),
        );
        assert_eq!(p, Path::new("/n/daily/2026-11-06.md"));
    }

    #[test]
    fn capture_in_blank_creates_nothing_and_text_writes_file() {
        let tmp = tempfile::tempdir().unwrap();
        let notes = tmp.path().join("notes");
        let now = d().and_time(t(9, 12));
        assert_eq!(capture_in(&notes, now, " \n").unwrap(), None);
        assert!(!notes.join("daily").exists());
        let c = capture_in(&notes, now, "idea").unwrap().unwrap();
        assert_eq!(
            c,
            Capture {
                time: "09:12".into(),
                text: "idea".into(),
                line: 4
            }
        );
        let f = daily_path(&notes, d());
        assert_eq!(
            fs::read_to_string(&f).unwrap(),
            "# Thursday, November 5, 2026\n\n## Captured\n- 09:12 idea\n"
        );
        capture_in(&notes, d().and_time(t(9, 20)), "two").unwrap();
        assert_eq!(captures_in(&notes, d()).unwrap().len(), 2);
    }

    #[test]
    fn capture_keeps_version() {
        let tmp = tempfile::tempdir().unwrap();
        let notes = tmp.path().join("notes");
        capture_in(&notes, d().and_time(t(9, 12)), "one").unwrap();
        capture_in(&notes, d().and_time(t(9, 20)), "two").unwrap();
        let f = daily_path(&notes, d());
        let v = crate::history::list_in(&notes, &f).unwrap();
        assert_eq!(v.len(), 1);
        assert_eq!(v[0].who, "daily");
        assert!(
            crate::history::read_in(&notes, &f, &v[0].id)
                .unwrap()
                .contains("09:12 one")
        );
    }

    #[test]
    fn today_path_does_not_create_file() {
        let tmp = tempfile::tempdir().unwrap();
        let p = today_path_in(tmp.path(), d()).unwrap();
        assert_eq!(p, daily_path(tmp.path(), d()));
        assert!(
            !p.exists(),
            "opening today's page must not create an empty file"
        );
    }
}
