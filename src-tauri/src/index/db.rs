//! The note index: a rebuildable SQLite file derived from the notes folder.
//! Privacy-critical: holds note text. Only this module writes it.
use crate::index::parse;
use crate::index::thoughts::{Kind, Thought};
use rusqlite::params;
use std::collections::{HashMap, HashSet};
use std::path::Path;

#[derive(Debug, thiserror::Error, serde::Serialize)]
pub enum IndexError {
    #[error("index error: {0}")]
    Db(String),
    /// The first sync after launch has not finished; the UI shows "Indexing…".
    #[error("indexing")]
    Indexing,
    #[error(transparent)]
    Path(#[from] crate::paths::PathError),
}

impl From<rusqlite::Error> for IndexError {
    fn from(e: rusqlite::Error) -> Self {
        IndexError::Db(e.to_string())
    }
}

pub struct Index {
    pub(crate) conn: rusqlite::Connection,
}

const VERSION: i64 = 1;

const SCHEMA: &str = "
CREATE TABLE files(rel TEXT PRIMARY KEY, mtime_ms INTEGER NOT NULL);
CREATE TABLE thoughts(id INTEGER PRIMARY KEY, rel TEXT NOT NULL REFERENCES files(rel) ON DELETE CASCADE,
  line INTEGER NOT NULL, kind TEXT NOT NULL, date_ms INTEGER NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL);
CREATE INDEX thoughts_rel ON thoughts(rel);
CREATE VIRTUAL TABLE thoughts_fts USING fts5(body, tokenize = 'unicode61 remove_diacritics 2');
CREATE TABLE links(thought INTEGER NOT NULL REFERENCES thoughts(id) ON DELETE CASCADE, target TEXT NOT NULL);
CREATE TABLE tags(thought INTEGER NOT NULL REFERENCES thoughts(id) ON DELETE CASCADE, tag TEXT NOT NULL);
CREATE TABLE terms(thought INTEGER NOT NULL REFERENCES thoughts(id) ON DELETE CASCADE, word TEXT NOT NULL, n INTEGER NOT NULL);
CREATE TABLE similar(a INTEGER NOT NULL REFERENCES thoughts(id) ON DELETE CASCADE,
  b INTEGER NOT NULL REFERENCES thoughts(id) ON DELETE CASCADE, score REAL NOT NULL, shared TEXT NOT NULL);
CREATE INDEX links_target ON links(target);
CREATE INDEX tags_tag ON tags(tag);
CREATE INDEX terms_word ON terms(word);
PRAGMA user_version = 1;
";

fn unique(items: Vec<String>) -> Vec<String> {
    let mut seen = HashSet::new();
    items
        .into_iter()
        .filter(|i| seen.insert(i.clone()))
        .collect()
}

impl Index {
    /// Opens the index at `path`. A file that is not SQLite or has another schema version is
    /// deleted and created again: the index is derived data and rebuilds from the notes.
    pub fn open(path: &Path) -> Result<Index, IndexError> {
        let fresh = |conn: rusqlite::Connection| -> Result<Index, IndexError> {
            conn.pragma_update(None, "journal_mode", "WAL")?;
            Self::init(conn)
        };
        let current = rusqlite::Connection::open(path).and_then(|c| {
            let v: i64 = c.pragma_query_value(None, "user_version", |r| r.get(0))?;
            Ok((c, v))
        });
        match current {
            Ok((conn, VERSION)) => {
                conn.pragma_update(None, "foreign_keys", "ON")?;
                Ok(Index { conn })
            }
            other => {
                drop(other);
                for suffix in ["", "-wal", "-shm"] {
                    let mut p = path.as_os_str().to_owned();
                    p.push(suffix);
                    let _ = std::fs::remove_file(&p);
                }
                fresh(rusqlite::Connection::open(path)?)
            }
        }
    }

    pub fn open_in_memory() -> Result<Index, IndexError> {
        Self::init(rusqlite::Connection::open_in_memory()?)
    }

    fn init(conn: rusqlite::Connection) -> Result<Index, IndexError> {
        conn.pragma_update(None, "foreign_keys", "ON")?;
        conn.execute_batch(SCHEMA)?;
        Ok(Index { conn })
    }

    pub fn replace_file(
        &mut self,
        rel: &str,
        mtime_ms: i64,
        thoughts: &[Thought],
    ) -> Result<(), IndexError> {
        let tx = self.conn.transaction()?;
        delete_file(&tx, rel)?;
        tx.execute(
            "INSERT INTO files(rel, mtime_ms) VALUES (?1, ?2)",
            params![rel, mtime_ms],
        )?;
        for t in thoughts {
            let kind = match t.kind {
                Kind::Note => "note",
                Kind::Capture => "capture",
            };
            tx.execute(
                "INSERT INTO thoughts(rel, line, kind, date_ms, title, body) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
                params![rel, t.line, kind, t.date_ms, t.title, t.body],
            )?;
            let id = tx.last_insert_rowid();
            tx.execute(
                "INSERT INTO thoughts_fts(rowid, body) VALUES (?1, ?2)",
                params![id, t.body],
            )?;
            for target in unique(parse::links(&t.body)) {
                tx.execute(
                    "INSERT INTO links(thought, target) VALUES (?1, ?2)",
                    params![id, target],
                )?;
            }
            let tags = unique(parse::tags(&t.body));
            let mut counts: HashMap<String, i64> = HashMap::new();
            for w in parse::words(&t.body) {
                *counts.entry(w).or_default() += 1;
            }
            for tag in &tags {
                tx.execute(
                    "INSERT INTO tags(thought, tag) VALUES (?1, ?2)",
                    params![id, tag],
                )?;
                // Shared tags count for similarity too.
                *counts.entry(format!("#{tag}")).or_default() += 1;
            }
            for (word, n) in counts {
                tx.execute(
                    "INSERT INTO terms(thought, word, n) VALUES (?1, ?2, ?3)",
                    params![id, word, n],
                )?;
            }
        }
        tx.commit()?;
        Ok(())
    }

    pub fn remove_file(&mut self, rel: &str) -> Result<(), IndexError> {
        let tx = self.conn.transaction()?;
        delete_file(&tx, rel)?;
        tx.commit()?;
        Ok(())
    }

    pub fn file_mtimes(&self) -> Result<HashMap<String, i64>, IndexError> {
        let mut stmt = self.conn.prepare("SELECT rel, mtime_ms FROM files")?;
        let rows = stmt.query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?;
        Ok(rows.collect::<Result<_, _>>()?)
    }
}

/// FTS rows have no foreign key, so they go first; everything else cascades from `files`.
fn delete_file(tx: &rusqlite::Transaction, rel: &str) -> Result<(), IndexError> {
    tx.execute(
        "DELETE FROM thoughts_fts WHERE rowid IN (SELECT id FROM thoughts WHERE rel = ?1)",
        [rel],
    )?;
    tx.execute("DELETE FROM files WHERE rel = ?1", [rel])?;
    Ok(())
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;

    pub(crate) fn thought(line: u32, kind: Kind, body: &str) -> Thought {
        Thought {
            line,
            kind,
            date_ms: line as i64,
            title: body.chars().take(10).collect(),
            body: body.into(),
        }
    }

    pub(crate) fn count(ix: &Index, table: &str) -> i64 {
        ix.conn
            .query_row(&format!("SELECT count(*) FROM {table}"), [], |r| r.get(0))
            .unwrap()
    }

    const TABLES: [&str; 7] = [
        "files",
        "thoughts",
        "thoughts_fts",
        "links",
        "tags",
        "terms",
        "similar",
    ];

    fn sample() -> Vec<Thought> {
        vec![
            thought(1, Kind::Note, "lease renewal [[Sam]] #work"),
            thought(4, Kind::Capture, "call about lease #home"),
        ]
    }

    #[test]
    fn replace_twice_is_idempotent() {
        let mut ix = Index::open_in_memory().unwrap();
        ix.replace_file("a.md", 1, &sample()).unwrap();
        let first: Vec<i64> = TABLES.iter().map(|t| count(&ix, t)).collect();
        ix.replace_file("a.md", 1, &sample()).unwrap();
        let second: Vec<i64> = TABLES.iter().map(|t| count(&ix, t)).collect();
        assert_eq!(first, second);
        assert_eq!(count(&ix, "links"), 1);
        assert_eq!(count(&ix, "tags"), 2);
        assert_eq!(ix.file_mtimes().unwrap()["a.md"], 1);
    }

    #[test]
    fn remove_file_clears_every_table() {
        let mut ix = Index::open_in_memory().unwrap();
        ix.replace_file("a.md", 1, &sample()).unwrap();
        ix.conn
            .execute("INSERT INTO similar(a, b, score, shared) SELECT min(id), max(id), 0.5, 'lease' FROM thoughts", [])
            .unwrap();
        ix.remove_file("a.md").unwrap();
        for t in TABLES {
            assert_eq!(count(&ix, t), 0, "{t} still has rows");
        }
    }

    #[test]
    fn garbage_file_is_rebuilt() {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path().join("index.sqlite");
        std::fs::write(&p, b"not sqlite at all, just bytes").unwrap();
        let ix = Index::open(&p).unwrap();
        assert_eq!(count(&ix, "files"), 0);
    }

    #[test]
    fn old_version_is_rebuilt() {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path().join("index.sqlite");
        {
            let mut ix = Index::open(&p).unwrap();
            ix.replace_file("a.md", 1, &sample()).unwrap();
            ix.conn.pragma_update(None, "user_version", 0).unwrap();
        }
        let ix = Index::open(&p).unwrap();
        assert_eq!(count(&ix, "files"), 0);
        assert_eq!(count(&ix, "thoughts"), 0);
    }
}
