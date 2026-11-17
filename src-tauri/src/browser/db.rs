//! browser.sqlite: spaces and tabs (step 6 phase 2). Privacy-critical: only this module opens or
//! writes the file. Nothing here touches the network.
use rusqlite::{OptionalExtension, params};
use serde::Serialize;
use std::path::Path;

pub const COLORS: [&str; 6] = ["blue", "green", "orange", "red", "purple", "gray"];

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Space {
    pub id: u32,
    pub name: String,
    pub color: String,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Tab {
    pub id: u32,
    pub space: u32,
    pub url: String,
    pub title: String,
    pub seen_ms: i64,
    pub keep_awake: bool,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct BrowserData {
    pub spaces: Vec<Space>,
    pub tabs: Vec<Tab>,
}

pub struct BrowserDb {
    conn: rusqlite::Connection,
}

type R<T> = Result<T, String>;

fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}

const SCHEMA: &str = "
CREATE TABLE spaces(id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, color TEXT NOT NULL, ord INTEGER NOT NULL);
CREATE TABLE tabs(id INTEGER PRIMARY KEY AUTOINCREMENT, space INTEGER NOT NULL, url TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL DEFAULT '', seen_ms INTEGER NOT NULL, keep_awake INTEGER NOT NULL DEFAULT 0, ord INTEGER NOT NULL);
CREATE INDEX tabs_space ON tabs(space, ord);
INSERT INTO spaces(name, color, ord) VALUES ('Personal', 'blue', 0);
INSERT INTO tabs(space, seen_ms, ord) VALUES (1, 0, 0);
PRAGMA user_version = 1;
";

fn check_name(name: &str) -> R<&str> {
    let n = name.trim();
    match n.chars().count() {
        0 => Err("A space needs a name.".into()),
        1..=40 => Ok(n),
        _ => Err("A space name can have 40 letters at most.".into()),
    }
}

impl BrowserDb {
    pub fn open(path: &Path) -> R<BrowserDb> {
        let conn = rusqlite::Connection::open(path).map_err(err)?;
        let version: i64 = conn
            .query_row("PRAGMA user_version", [], |r| r.get(0))
            .map_err(err)?;
        if version < 1 {
            conn.execute_batch(SCHEMA).map_err(err)?;
        }
        Ok(BrowserDb { conn })
    }

    pub fn data(&self) -> R<BrowserData> {
        let spaces = self
            .conn
            .prepare("SELECT id, name, color FROM spaces ORDER BY ord")
            .map_err(err)?
            .query_map([], |r| {
                Ok(Space {
                    id: r.get(0)?,
                    name: r.get(1)?,
                    color: r.get(2)?,
                })
            })
            .map_err(err)?
            .collect::<Result<_, _>>()
            .map_err(err)?;
        let tabs = self
            .conn
            .prepare(
                "SELECT id, space, url, title, seen_ms, keep_awake FROM tabs ORDER BY space, ord",
            )
            .map_err(err)?
            .query_map([], |r| {
                Ok(Tab {
                    id: r.get(0)?,
                    space: r.get(1)?,
                    url: r.get(2)?,
                    title: r.get(3)?,
                    seen_ms: r.get(4)?,
                    keep_awake: r.get::<_, i64>(5)? != 0,
                })
            })
            .map_err(err)?
            .collect::<Result<_, _>>()
            .map_err(err)?;
        Ok(BrowserData { spaces, tabs })
    }

    /// Adds a space with one empty tab; returns the space id.
    pub fn add_space(&self, name: &str, color: &str, now_ms: i64) -> R<u32> {
        let name = check_name(name)?;
        if !COLORS.contains(&color) {
            return Err("That color is not on the list.".into());
        }
        let tx = self.conn.unchecked_transaction().map_err(err)?;
        tx.execute(
            "INSERT INTO spaces(name, color, ord) SELECT ?1, ?2, COALESCE(MAX(ord) + 1, 0) FROM spaces",
            params![name, color],
        )
        .map_err(err)?;
        let id = tx.last_insert_rowid() as u32;
        tx.execute(
            "INSERT INTO tabs(space, seen_ms, ord) VALUES (?1, ?2, 0)",
            params![id, now_ms],
        )
        .map_err(err)?;
        tx.commit().map_err(err)?;
        Ok(id)
    }

    pub fn rename_space(&self, id: u32, name: &str) -> R<()> {
        let name = check_name(name)?;
        self.conn
            .execute(
                "UPDATE spaces SET name = ?1 WHERE id = ?2",
                params![name, id],
            )
            .map_err(err)?;
        Ok(())
    }

    /// Deletes a space and its tabs; returns the deleted tab ids.
    pub fn delete_space(&self, id: u32) -> R<Vec<u32>> {
        let tx = self.conn.unchecked_transaction().map_err(err)?;
        let count: i64 = tx
            .query_row("SELECT COUNT(*) FROM spaces", [], |r| r.get(0))
            .map_err(err)?;
        if count <= 1 {
            return Err("The last space cannot be deleted.".into());
        }
        let ids = tx
            .prepare("SELECT id FROM tabs WHERE space = ?1")
            .map_err(err)?
            .query_map([id], |r| r.get(0))
            .map_err(err)?
            .collect::<Result<Vec<u32>, _>>()
            .map_err(err)?;
        tx.execute("DELETE FROM tabs WHERE space = ?1", [id])
            .map_err(err)?;
        tx.execute("DELETE FROM spaces WHERE id = ?1", [id])
            .map_err(err)?;
        tx.commit().map_err(err)?;
        Ok(ids)
    }

    /// Inserts a tab at index `at` (clamped to the end); returns its id.
    pub fn add_tab(&self, space: u32, at: usize, url: &str, now_ms: i64) -> R<u32> {
        let tx = self.conn.unchecked_transaction().map_err(err)?;
        let exists: i64 = tx
            .query_row("SELECT COUNT(*) FROM spaces WHERE id = ?1", [space], |r| {
                r.get(0)
            })
            .map_err(err)?;
        if exists == 0 {
            return Err("That space no longer exists.".into());
        }
        let n: i64 = tx
            .query_row("SELECT COUNT(*) FROM tabs WHERE space = ?1", [space], |r| {
                r.get(0)
            })
            .map_err(err)?;
        let at = (at as i64).min(n);
        tx.execute(
            "UPDATE tabs SET ord = ord + 1 WHERE space = ?1 AND ord >= ?2",
            params![space, at],
        )
        .map_err(err)?;
        tx.execute(
            "INSERT INTO tabs(space, url, seen_ms, ord) VALUES (?1, ?2, ?3, ?4)",
            params![space, url, now_ms, at],
        )
        .map_err(err)?;
        let id = tx.last_insert_rowid() as u32;
        tx.commit().map_err(err)?;
        Ok(id)
    }

    /// Deletes a tab; a space never stays empty, so the last tab is replaced by an empty one.
    pub fn delete_tab(&self, id: u32, now_ms: i64) -> R<()> {
        let tx = self.conn.unchecked_transaction().map_err(err)?;
        let found: Option<(u32, i64)> = tx
            .query_row("SELECT space, ord FROM tabs WHERE id = ?1", [id], |r| {
                Ok((r.get(0)?, r.get(1)?))
            })
            .optional()
            .map_err(err)?;
        let Some((space, ord)) = found else {
            return Ok(());
        };
        tx.execute("DELETE FROM tabs WHERE id = ?1", [id])
            .map_err(err)?;
        tx.execute(
            "UPDATE tabs SET ord = ord - 1 WHERE space = ?1 AND ord > ?2",
            params![space, ord],
        )
        .map_err(err)?;
        let left: i64 = tx
            .query_row("SELECT COUNT(*) FROM tabs WHERE space = ?1", [space], |r| {
                r.get(0)
            })
            .map_err(err)?;
        if left == 0 {
            tx.execute(
                "INSERT INTO tabs(space, seen_ms, ord) VALUES (?1, ?2, 0)",
                params![space, now_ms],
            )
            .map_err(err)?;
        }
        tx.commit().map_err(err)
    }

    pub fn set_seen(&self, id: u32, now_ms: i64) -> R<()> {
        self.conn
            .execute(
                "UPDATE tabs SET seen_ms = ?1 WHERE id = ?2",
                params![now_ms, id],
            )
            .map_err(err)?;
        Ok(())
    }

    pub fn set_keep(&self, id: u32, keep: bool) -> R<()> {
        self.conn
            .execute(
                "UPDATE tabs SET keep_awake = ?1 WHERE id = ?2",
                params![keep, id],
            )
            .map_err(err)?;
        Ok(())
    }

    /// Saves the page's address and title, each only when given. A missing tab is ignored.
    pub fn set_page(&self, id: u32, url: Option<&str>, title: Option<&str>) -> R<()> {
        self.conn
            .execute(
                "UPDATE tabs SET url = COALESCE(?1, url), title = COALESCE(?2, title) WHERE id = ?3",
                params![url, title, id],
            )
            .map_err(err)?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn db() -> (tempfile::TempDir, BrowserDb) {
        let dir = tempfile::tempdir().unwrap();
        let db = BrowserDb::open(&dir.path().join("browser.sqlite")).unwrap();
        (dir, db)
    }
    fn urls(d: &BrowserDb, space: u32) -> Vec<String> {
        d.data()
            .unwrap()
            .tabs
            .into_iter()
            .filter(|t| t.space == space)
            .map(|t| t.url)
            .collect()
    }

    #[test]
    fn new_db_has_personal_with_one_empty_tab() {
        let (_d, db) = db();
        let data = db.data().unwrap();
        assert_eq!(data.spaces.len(), 1);
        assert_eq!(data.spaces[0].name, "Personal");
        assert_eq!(data.spaces[0].color, "blue");
        assert_eq!(data.tabs.len(), 1);
        assert_eq!(data.tabs[0].url, "");
    }

    #[test]
    fn reopen_keeps_spaces_and_tabs() {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path().join("browser.sqlite");
        let db = BrowserDb::open(&p).unwrap();
        db.add_space("School", "red", 5).unwrap();
        let before = db.data().unwrap();
        drop(db);
        assert_eq!(BrowserDb::open(&p).unwrap().data().unwrap(), before);
    }

    #[test]
    fn user_version_is_1() {
        let (_d, db) = db();
        let v: i64 = db
            .conn
            .query_row("PRAGMA user_version", [], |r| r.get(0))
            .unwrap();
        assert_eq!(v, 1);
    }

    #[test]
    fn add_tab_inserts_at_index() {
        let (_d, db) = db();
        let s = db.data().unwrap().spaces[0].id;
        db.add_tab(s, 1, "a", 1).unwrap();
        db.add_tab(s, 2, "b", 2).unwrap();
        db.add_tab(s, 1, "x", 3).unwrap();
        assert_eq!(urls(&db, s), ["", "x", "a", "b"]);
    }

    #[test]
    fn add_tab_to_a_missing_space_is_refused() {
        let (_d, db) = db();
        let before = db.data().unwrap();
        assert_eq!(
            db.add_tab(999, 0, "a", 1),
            Err("That space no longer exists.".to_string())
        );
        assert_eq!(db.data().unwrap(), before);
    }

    #[test]
    fn deleting_the_last_tab_leaves_one_empty_tab() {
        let (_d, db) = db();
        let s = db.data().unwrap().spaces[0].id;
        let t = db.add_tab(s, 1, "a", 1).unwrap();
        let first = db.data().unwrap().tabs[0].id;
        db.delete_tab(first, 2).unwrap();
        db.delete_tab(t, 9).unwrap();
        let tabs = db.data().unwrap().tabs;
        assert_eq!(tabs.len(), 1);
        assert_eq!(
            (
                tabs[0].url.as_str(),
                tabs[0].title.as_str(),
                tabs[0].seen_ms
            ),
            ("", "", 9)
        );
        assert_eq!(tabs[0].space, s);
    }

    #[test]
    fn delete_space_removes_its_tabs_and_returns_their_ids() {
        let (_d, db) = db();
        let s2 = db.add_space("School", "red", 1).unwrap();
        let t = db.add_tab(s2, 1, "a", 1).unwrap();
        let mut ids: Vec<u32> = db
            .data()
            .unwrap()
            .tabs
            .iter()
            .filter(|t| t.space == s2)
            .map(|t| t.id)
            .collect();
        ids.sort();
        let mut got = db.delete_space(s2).unwrap();
        got.sort();
        assert_eq!(got, ids);
        assert!(got.contains(&t));
        let data = db.data().unwrap();
        assert_eq!(data.spaces.len(), 1);
        assert!(data.tabs.iter().all(|t| t.space != s2));
    }

    #[test]
    fn the_last_space_cannot_be_deleted() {
        let (_d, db) = db();
        let before = db.data().unwrap();
        assert!(db.delete_space(before.spaces[0].id).is_err());
        assert_eq!(db.data().unwrap(), before);
    }

    #[test]
    fn names_are_trimmed_and_checked() {
        let (_d, db) = db();
        assert!(db.add_space("", "blue", 0).is_err());
        assert!(db.add_space("   ", "blue", 0).is_err());
        assert!(db.add_space(&"a".repeat(41), "blue", 0).is_err());
        assert!(db.add_space(&"é".repeat(40), "blue", 0).is_ok());
        let id = db.add_space("  School ", "green", 0).unwrap();
        let name = |d: &BrowserDb| {
            d.data()
                .unwrap()
                .spaces
                .into_iter()
                .find(|s| s.id == id)
                .unwrap()
                .name
        };
        assert_eq!(name(&db), "School");
        assert!(db.rename_space(id, " ").is_err());
        db.rename_space(id, " Work ").unwrap();
        assert_eq!(name(&db), "Work");
    }

    #[test]
    fn colors_outside_the_list_are_refused() {
        let (_d, db) = db();
        assert!(db.add_space("x", "#fff", 0).is_err());
    }

    #[test]
    fn set_page_on_a_missing_tab_is_ignored() {
        let (_d, db) = db();
        let before = db.data().unwrap();
        db.set_page(999, Some("u"), Some("t")).unwrap();
        assert_eq!(db.data().unwrap(), before);
    }

    #[test]
    fn set_page_without_title_keeps_the_title() {
        let (_d, db) = db();
        let id = db.data().unwrap().tabs[0].id;
        db.set_page(id, Some("https://a.com"), Some("A")).unwrap();
        db.set_page(id, Some("https://b.com"), None).unwrap();
        let t = db.data().unwrap().tabs.remove(0);
        assert_eq!((t.url.as_str(), t.title.as_str()), ("https://b.com", "A"));
    }

    #[test]
    fn seen_and_keep_update_the_tab() {
        let (_d, db) = db();
        let id = db.data().unwrap().tabs[0].id;
        db.set_seen(id, 77).unwrap();
        db.set_keep(id, true).unwrap();
        let t = db.data().unwrap().tabs.remove(0);
        assert_eq!((t.seen_ms, t.keep_awake), (77, true));
    }

    #[test]
    fn ids_are_not_reused() {
        let (_d, db) = db();
        let s = db.data().unwrap().spaces[0].id;
        let a = db.add_tab(s, 1, "a", 1).unwrap();
        db.delete_tab(a, 2).unwrap();
        assert!(db.add_tab(s, 1, "b", 3).unwrap() > a);
    }
}
