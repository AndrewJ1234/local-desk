//! Read-only table of notes + frontmatter. Privacy-critical: reads the notes folder only,
//! never writes, never touches the network.
use crate::notes::list_notes_in;
use crate::paths::{PathError, notes_dir};
use crate::state::AppState;
use serde::Serialize;
use std::fs::File;
use std::io::Read;
use std::path::Path;
use tauri::State;

const MAX_HEAD_BYTES: u64 = 64 * 1024;

#[derive(Serialize, Debug)]
pub struct TableRow {
    pub path: String,
    pub rel: String,
    pub folder: String,
    pub modified_ms: u64,
    pub created_ms: u64,
    pub text: String,
    pub props: Vec<(String, String)>,
}

fn unquote(s: &str) -> &str {
    let s = s.trim();
    for q in ['"', '\''] {
        if let Some(i) = s.strip_prefix(q).and_then(|r| r.strip_suffix(q)) {
            return i;
        }
    }
    s
}

pub fn parse_frontmatter(text: &str) -> Vec<(String, String)> {
    let mut lines = text.strip_prefix('\u{feff}').unwrap_or(text).lines(); // editors may save a BOM
    if lines.next().map(str::trim_end) != Some("---") {
        return vec![];
    }
    let mut body = vec![];
    let mut closed = false;
    for l in lines {
        if l.trim_end() == "---" {
            closed = true;
            break;
        }
        body.push(l);
    }
    if !closed {
        return vec![];
    }
    let mut out: Vec<(String, String)> = vec![];
    let mut i = 0;
    while i < body.len() {
        let line = body[i];
        i += 1;
        if line.starts_with(char::is_whitespace) || line.starts_with("- ") || line.starts_with('#')
        {
            continue;
        }
        let Some((k, v)) = line.split_once(':') else {
            continue;
        };
        let key = k.trim();
        let v = v.trim();
        if key.is_empty() {
            continue;
        }
        let value = if v.is_empty() {
            let start = i;
            while i < body.len()
                && (body[i].starts_with(char::is_whitespace) || body[i].starts_with("- "))
                && !body[i].trim().is_empty()
            {
                i += 1;
            }
            let block: Vec<&str> = body[start..i].iter().map(|l| l.trim()).collect();
            if !block.is_empty() && block.iter().all(|l| l.starts_with("- ")) {
                block
                    .iter()
                    .map(|l| unquote(&l[2..]))
                    .collect::<Vec<_>>()
                    .join(", ")
            } else {
                block.join(" ")
            }
        } else if let Some(inner) = v.strip_prefix('[').and_then(|r| r.strip_suffix(']')) {
            inner.split(',').map(unquote).collect::<Vec<_>>().join(", ")
        } else {
            unquote(v).to_string()
        };
        if !out.iter().any(|(ek, _)| ek == key) {
            out.push((key.to_string(), value));
        }
    }
    out
}

fn read_head(p: &Path) -> Option<String> {
    let mut buf = vec![];
    File::open(p)
        .ok()?
        .take(MAX_HEAD_BYTES)
        .read_to_end(&mut buf)
        .ok()?;
    Some(String::from_utf8_lossy(&buf).into_owned())
}

/// Reuses `list_notes_in`, which skips symlinks, so rows stay inside `notes`.
pub fn notes_table_in(notes: &Path) -> Result<Vec<TableRow>, PathError> {
    Ok(list_notes_in(notes)?
        .into_iter()
        .map(|n| {
            let text = read_head(Path::new(&n.path)).unwrap_or_default();
            let created_ms = std::fs::metadata(&n.path)
                .and_then(|m| m.created())
                .ok()
                .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                .map_or(n.modified_ms, |d| d.as_millis() as u64);
            TableRow {
                props: parse_frontmatter(&text),
                folder: n.rel.rsplit_once('/').map_or("", |(d, _)| d).to_string(),
                path: n.path,
                rel: n.rel,
                modified_ms: n.modified_ms,
                created_ms,
                text,
            }
        })
        .collect())
}

#[tauri::command]
pub fn notes_table(state: State<AppState>) -> Result<Vec<TableRow>, PathError> {
    let notes = state.guard()?.check(&notes_dir())?;
    notes_table_in(&notes)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::os::unix::fs::symlink;

    #[test]
    fn parses_scalars_lists_and_raw() {
        let t = "---\r\nstatus: \"active\"\r\ntime: 10:30\r\ntags: [a, 'b']\r\nppl:\r\n  - Ann\r\n  - Bo\r\nmeta:\r\n  x: 1\r\n---\r\nbody";
        assert_eq!(
            parse_frontmatter(t),
            vec![
                ("status".into(), "active".into()),
                ("time".into(), "10:30".into()),
                ("tags".into(), "a, b".into()),
                ("ppl".into(), "Ann, Bo".into()),
                ("meta".into(), "x: 1".into())
            ]
        );
    }

    #[test]
    fn duplicate_key_keeps_first() {
        let t = "---\na: 1\n# c\n\na: 2\n---";
        assert_eq!(parse_frontmatter(t), vec![("a".into(), "1".into())]);
    }

    #[test]
    fn no_frontmatter_unless_line_one_and_closed() {
        assert!(parse_frontmatter("hi\n---\na: 1\n---").is_empty());
        assert!(parse_frontmatter("---\na: 1\nnever closed").is_empty());
    }

    #[test]
    fn skips_bom_and_comment_lines() {
        assert_eq!(
            parse_frontmatter("\u{feff}---\n# todo: x\na: 1\n---"),
            vec![("a".into(), "1".into())]
        );
    }

    #[test]
    fn table_rows_stay_inside_notes_and_skip_symlinks() {
        let t = tempfile::tempdir().unwrap();
        let notes = t.path().join("notes");
        let outside = t.path().join("outside");
        fs::create_dir_all(notes.join("sub")).unwrap();
        fs::create_dir_all(&outside).unwrap();
        fs::write(notes.join("a.md"), "---\nstatus: x\n---").unwrap();
        fs::write(notes.join("sub/b.md"), "no fm").unwrap();
        fs::write(notes.join("bad.md"), [0xff, 0xfe]).unwrap();
        fs::write(outside.join("secret.md"), "---\ns: 1\n---").unwrap();
        symlink(outside.join("secret.md"), notes.join("link.md")).unwrap();
        symlink(&outside, notes.join("dir")).unwrap();

        let rows = notes_table_in(&notes).unwrap();
        let rels: Vec<&str> = rows.iter().map(|r| r.rel.as_str()).collect();
        assert_eq!(rels, ["a.md", "bad.md", "sub/b.md"]);
        assert_eq!(rows[0].props, vec![("status".to_string(), "x".to_string())]);
        assert_eq!(rows[0].folder, "");
        assert!(rows[1].props.is_empty());
        assert_eq!(rows[2].folder, "sub");
        assert!(rows.iter().all(|r| !r.path.contains("outside/")));
        assert_eq!(rows[0].text, "---\nstatus: x\n---");
        assert_eq!(rows[2].text, "no fm");
        assert_eq!(rows[1].text, "\u{fffd}\u{fffd}");
        assert!(rows.iter().all(|r| r.created_ms > 0));
    }

    #[test]
    fn reads_only_first_64_kib() {
        let t = tempfile::tempdir().unwrap();
        fs::write(
            t.path().join("big.md"),
            format!("---\n{}\n---", "x".repeat(70 * 1024)),
        )
        .unwrap();
        let rows = notes_table_in(t.path()).unwrap();
        assert!(rows[0].props.is_empty());
        assert_eq!(rows[0].text.len(), 64 * 1024);
    }
}
