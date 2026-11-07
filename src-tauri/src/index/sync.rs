//! Keeps the index in step with the notes folder by comparing file modification times.
use crate::index::db::{Index, IndexError};
use crate::index::{similar, thoughts};
use crate::notes::{list_notes_in, read_text_in};
use crate::paths::PathGuard;
use std::collections::HashSet;
use std::path::{Path, PathBuf};

pub fn index_path(data_dir: &Path) -> PathBuf {
    data_dir.join("index.sqlite")
}

/// Re-reads every note whose mtime differs from the index, drops notes that are gone, and
/// recomputes similar thoughts when anything changed. Returns whether anything changed.
/// A file that cannot be read (not UTF-8, too large, deleted mid-sync) is left out; the rest
/// of the sync goes on.
pub fn sync_all(ix: &mut Index, notes: &Path) -> Result<bool, IndexError> {
    let guard = PathGuard::new(vec![notes.to_path_buf()]);
    let indexed = ix.file_mtimes()?;
    let on_disk = list_notes_in(notes)?;
    let mut changed = false;
    for note in &on_disk {
        let mtime = note.modified_ms as i64;
        if indexed.get(&note.rel) == Some(&mtime) {
            continue;
        }
        match read_text_in(&guard, Path::new(&note.path)) {
            Ok(text) => {
                ix.replace_file(&note.rel, mtime, &thoughts::split(&note.rel, &text, mtime))?
            }
            Err(_) if indexed.contains_key(&note.rel) => ix.remove_file(&note.rel)?,
            Err(_) => continue,
        }
        changed = true;
    }
    let present: HashSet<&str> = on_disk.iter().map(|n| n.rel.as_str()).collect();
    for rel in indexed.keys().filter(|r| !present.contains(r.as_str())) {
        ix.remove_file(rel)?;
        changed = true;
    }
    if changed {
        similar::recompute(ix)?;
    }
    Ok(changed)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::time::Duration;

    /// Every table as sorted text rows keyed by file and line, so row ids do not matter.
    fn dump(ix: &Index) -> Vec<String> {
        let q = [
            "SELECT 'f', rel, mtime_ms FROM files",
            "SELECT 't', rel || ':' || line, kind || '|' || date_ms || '|' || title || '|' || body FROM thoughts",
            "SELECT 'x', t.rel || ':' || t.line, f.body FROM thoughts_fts f JOIN thoughts t ON t.id = f.rowid",
            "SELECT 'l', t.rel || ':' || t.line, l.target FROM links l JOIN thoughts t ON t.id = l.thought",
            "SELECT 'g', t.rel || ':' || t.line, g.tag FROM tags g JOIN thoughts t ON t.id = g.thought",
            "SELECT 'w', t.rel || ':' || t.line, w.word || '=' || w.n FROM terms w JOIN thoughts t ON t.id = w.thought",
            // A pair is unordered: its stored order follows row ids, which differ between indexes.
            "SELECT 's', min(a.rel || ':' || a.line, b.rel || ':' || b.line) || '~' || max(a.rel || ':' || a.line, b.rel || ':' || b.line), \
             round(s.score, 6) || '|' || s.shared FROM similar s JOIN thoughts a ON a.id = s.a JOIN thoughts b ON b.id = s.b",
        ];
        let mut out = Vec::new();
        for sql in q {
            let mut st = ix.conn.prepare(sql).unwrap();
            let rows = st
                .query_map([], |r| {
                    Ok(format!(
                        "{}|{}|{}",
                        r.get::<_, String>(0)?,
                        r.get::<_, String>(1)?,
                        r.get::<_, rusqlite::types::Value>(2)
                            .map(|v| format!("{v:?}"))?
                    ))
                })
                .unwrap();
            out.extend(rows.map(Result::unwrap));
        }
        out.sort();
        out
    }

    fn write(dir: &Path, rel: &str, text: &str) {
        let p = dir.join(rel);
        fs::create_dir_all(p.parent().unwrap()).unwrap();
        fs::write(p, text).unwrap();
        // mtimes are compared in whole milliseconds: keep two writes of one file apart.
        std::thread::sleep(Duration::from_millis(15));
    }

    #[test]
    fn rebuild_equals_incremental() {
        let dir = tempfile::tempdir().unwrap();
        let notes = dir.path();
        write(notes, "a.md", "# A\nlease renewal [[B]] #work");
        write(notes, "b.md", "# B\nrenewal of the lease");
        write(
            notes,
            "daily/2026-11-06.md",
            "# Friday\n\n## Captured\n- 09:12 lease call #work\n",
        );
        let mut inc = Index::open_in_memory().unwrap();
        assert!(sync_all(&mut inc, notes).unwrap());
        assert!(!sync_all(&mut inc, notes).unwrap(), "nothing changed");
        write(notes, "a.md", "# A\nnew text about gardens #home");
        sync_all(&mut inc, notes).unwrap();
        fs::remove_file(notes.join("b.md")).unwrap();
        sync_all(&mut inc, notes).unwrap();
        write(notes, "c.md", "# C\ngardens and a lease");
        sync_all(&mut inc, notes).unwrap();

        let mut fresh = Index::open_in_memory().unwrap();
        sync_all(&mut fresh, notes).unwrap();
        assert_eq!(dump(&inc), dump(&fresh));
        assert!(!dump(&inc).iter().any(|r| r.contains("b.md")));
    }

    #[test]
    fn index_path_inside_data_dir() {
        let d = Path::new("/Users/x/big-app-data");
        assert!(index_path(d).starts_with(d));
        assert_eq!(index_path(d).file_name().unwrap(), "index.sqlite");
    }

    #[test]
    fn bad_files_are_skipped() {
        let dir = tempfile::tempdir().unwrap();
        let notes = dir.path();
        fs::write(notes.join("bin.md"), [0xff, 0xfe, 0x00, 0x80]).unwrap();
        fs::write(notes.join("big.md"), vec![b'a'; 6 * 1024 * 1024]).unwrap();
        write(notes, "good.md", "# Good\nfine");
        let mut ix = Index::open_in_memory().unwrap();
        sync_all(&mut ix, notes).unwrap();
        let files = ix.file_mtimes().unwrap();
        assert!(files.contains_key("good.md"));
        assert!(!files.contains_key("bin.md") && !files.contains_key("big.md"));
    }
}
