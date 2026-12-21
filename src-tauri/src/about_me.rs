//! The owner's `notes/About me.md`: read-only for the Weekly Review prompt (local model only).

use crate::paths::notes_dir;
use crate::review::rules_path;
use serde::Serialize;
use std::fs::OpenOptions;
use std::io::Write;
use std::path::{Path, PathBuf};

const CAP: usize = 2000;

pub const TEMPLATE: &str = "# About me\n\n\
<!-- Who you are, in a few lines. The Weekly Review reads this note. -->\n\n\
## How to talk to me\n\n\
<!-- Tone and style you want, e.g. short and direct. -->\n\n\
## My rules\n\n\
<!-- One rule per line, starting with \"- \". -->\n";

#[derive(Serialize, Debug, PartialEq)]
pub struct Used {
    pub rules: usize,
    pub cut: bool,
}

fn strip_comments(text: &str) -> String {
    let mut out = String::new();
    let mut rest = text;
    while let Some(i) = rest.find("<!--") {
        out.push_str(&rest[..i]);
        match rest[i..].find("-->") {
            Some(j) => rest = &rest[i + j + 3..],
            None => return out, // unclosed comment hides the rest
        }
    }
    out.push_str(rest);
    out
}

fn is_heading(l: &str) -> bool {
    l.trim_start_matches('#').starts_with(' ') && l.starts_with('#')
}

fn count_rules(text: &str) -> usize {
    text.lines()
        .skip_while(|l| l.trim_end() != "## My rules")
        .skip(1)
        .take_while(|l| !is_heading(l))
        .filter(|l| l.starts_with("- "))
        .count()
}

/// The note without comments, cut to 2,000 chars, plus what was used. None if unreadable or empty.
pub fn read_in(notes: &Path) -> Option<(String, Used)> {
    let raw = std::fs::read_to_string(rules_path(notes)).ok()?;
    let text = strip_comments(&raw);
    let text = text.trim();
    if text.lines().all(|l| l.trim().is_empty() || is_heading(l)) {
        return None;
    }
    let rules = count_rules(text);
    let cut = text.chars().count() > CAP;
    let body: String = text
        .chars()
        .take(CAP)
        .collect::<String>()
        .trim_end()
        .to_string();
    Some((body, Used { rules, cut }))
}

pub fn for_prompt(notes: &Path) -> Option<String> {
    read_in(notes).map(|(t, _)| t)
}

/// Path of the note, created from `TEMPLATE` if missing. An existing file is never touched.
pub fn open_in(notes: &Path) -> Result<PathBuf, String> {
    let path = rules_path(notes);
    std::fs::create_dir_all(notes).map_err(|e| format!("Could not create About me ({e})."))?;
    match OpenOptions::new().write(true).create_new(true).open(&path) {
        Ok(mut f) => f
            .write_all(TEMPLATE.as_bytes())
            .map_err(|e| format!("Could not create About me ({e})."))?,
        Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {}
        Err(e) => return Err(format!("Could not create About me ({e}).")),
    }
    Ok(path)
}

#[tauri::command]
pub fn about_me_open() -> Result<String, String> {
    open_in(&notes_dir()).map(|p| p.to_string_lossy().into_owned())
}

#[tauri::command]
pub fn about_me_status() -> Option<Used> {
    read_in(&notes_dir()).map(|(_, u)| u)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use tempfile::tempdir;

    #[test]
    fn missing_and_template_only_are_none() {
        let t = tempdir().unwrap();
        assert!(read_in(t.path()).is_none());
        open_in(t.path()).unwrap();
        assert!(read_in(t.path()).is_none(), "untouched template");
        fs::write(rules_path(t.path()), "<!-- a\nb -->\n  \n<!-- c -->").unwrap();
        assert!(read_in(t.path()).is_none());
        assert!(for_prompt(t.path()).is_none());
    }

    #[test]
    fn comments_stripped_rules_counted_in_section_only() {
        let t = tempdir().unwrap();
        fs::write(
            rules_path(t.path()),
            "# About me\n- not a rule\n<!-- hint -->\nI am Gang.\n## My rules\n<!-- - hidden -->\n- one\n- two\nplain\n## Other\n- three\n",
        )
        .unwrap();
        let (text, used) = read_in(t.path()).unwrap();
        assert!(!text.contains("hint") && !text.contains("hidden"));
        assert!(text.contains("I am Gang."));
        assert_eq!(
            used,
            Used {
                rules: 2,
                cut: false
            }
        );
    }

    #[test]
    fn tag_line_does_not_end_rules() {
        let t = tempdir().unwrap();
        fs::write(rules_path(t.path()), "## My rules\n- a\n#tag\n- b\n").unwrap();
        assert_eq!(read_in(t.path()).unwrap().1.rules, 2);
    }

    #[test]
    fn cap_leaves_no_trailing_space() {
        let t = tempdir().unwrap();
        fs::write(
            rules_path(t.path()),
            format!("{} {}", "a".repeat(1999), "c".repeat(50)),
        )
        .unwrap();
        assert_eq!(read_in(t.path()).unwrap().0.chars().count(), 1999);
    }

    #[test]
    fn no_rules_heading_counts_zero() {
        let t = tempdir().unwrap();
        fs::write(rules_path(t.path()), "# About me\n- a\n- b\n").unwrap();
        assert_eq!(
            read_in(t.path()).unwrap().1,
            Used {
                rules: 0,
                cut: false
            }
        );
    }

    #[test]
    fn non_utf8_is_none() {
        let t = tempdir().unwrap();
        fs::write(rules_path(t.path()), [0xff, 0xfe, 0xfd]).unwrap();
        assert!(read_in(t.path()).is_none());
    }

    #[test]
    fn cap_cuts_on_chars() {
        let t = tempdir().unwrap();
        fs::write(rules_path(t.path()), "é".repeat(2100)).unwrap();
        let (text, used) = read_in(t.path()).unwrap();
        assert_eq!(text.chars().count(), 2000);
        assert!(used.cut);
    }

    #[test]
    fn open_never_overwrites() {
        let t = tempdir().unwrap();
        let p = open_in(t.path()).unwrap();
        assert!(p.ends_with("About me.md"));
        assert_eq!(fs::read_to_string(&p).unwrap(), TEMPLATE);
        fs::write(&p, "mine").unwrap();
        assert_eq!(open_in(t.path()).unwrap(), p);
        assert_eq!(fs::read_to_string(&p).unwrap(), "mine");
    }
}
