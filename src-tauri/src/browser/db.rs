//! browser.sqlite: spaces, tabs, folders and saved pages (step 6 phases 2-3). Privacy-critical: only this module opens or
//! writes the file. Nothing here touches the network.
use rusqlite::{OptionalExtension, Transaction, params};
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
pub struct Folder {
    pub id: u32,
    pub space: u32,
    pub name: String,
    pub used_ms: i64,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Page {
    pub id: u32,
    pub folder: u32,
    pub title: String,
    pub url: String,
    pub thought: String,
    pub added_ms: i64,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct BrowserData {
    pub spaces: Vec<Space>,
    pub tabs: Vec<Tab>,
    pub folders: Vec<Folder>,
    pub pages: Vec<Page>,
    /// Hosts where the owner switched the ad blocker off, sorted.
    pub adblock_off: Vec<String>,
}

/// Where a saved page goes: an existing folder, or a folder found or made by name.
pub enum SaveTo {
    Folder(u32),
    New(String),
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

const SCHEMA_V2: &str = "
CREATE TABLE folders(id INTEGER PRIMARY KEY AUTOINCREMENT, space INTEGER NOT NULL, name TEXT NOT NULL,
  ord INTEGER NOT NULL, used_ms INTEGER NOT NULL DEFAULT 0);
CREATE TABLE pages(id INTEGER PRIMARY KEY AUTOINCREMENT, folder INTEGER NOT NULL, title TEXT NOT NULL,
  url TEXT NOT NULL, thought TEXT NOT NULL DEFAULT '', added_ms INTEGER NOT NULL);
CREATE INDEX pages_folder ON pages(folder, added_ms);
PRAGMA user_version = 2;
";

const SCHEMA_V3: &str = "
CREATE TABLE adblock_off(host TEXT PRIMARY KEY);
PRAGMA user_version = 3;
";

/// `what` is "space" or "folder"; the messages name it.
fn check_name<'a>(name: &'a str, what: &str) -> R<&'a str> {
    let n = name.trim();
    match n.chars().count() {
        0 => Err(format!("A {what} needs a name.")),
        1..=40 => Ok(n),
        _ => Err(format!("A {what} name can have 40 letters at most.")),
    }
}

/// Deletes a tab and closes the gap; a space never stays empty, so the last tab is replaced by an empty one.
fn remove_tab(tx: &Transaction, id: u32, now_ms: i64) -> R<()> {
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
    Ok(())
}

impl BrowserDb {
    pub fn open(path: &Path) -> R<BrowserDb> {
        let conn = rusqlite::Connection::open(path).map_err(err)?;
        let version: i64 = conn
            .query_row("PRAGMA user_version", [], |r| r.get(0))
            .map_err(err)?;
        // One transaction per version (user_version is transactional): a failed upgrade leaves the file as it was.
        for (to, sql) in [(1, SCHEMA), (2, SCHEMA_V2), (3, SCHEMA_V3)] {
            if version < to {
                let tx = conn.unchecked_transaction().map_err(err)?;
                tx.execute_batch(sql).map_err(err)?;
                tx.commit().map_err(err)?;
            }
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
        let folders = self
            .conn
            .prepare("SELECT id, space, name, used_ms FROM folders ORDER BY space, ord")
            .map_err(err)?
            .query_map([], |r| {
                Ok(Folder {
                    id: r.get(0)?,
                    space: r.get(1)?,
                    name: r.get(2)?,
                    used_ms: r.get(3)?,
                })
            })
            .map_err(err)?
            .collect::<Result<_, _>>()
            .map_err(err)?;
        let pages = self
            .conn
            .prepare(
                "SELECT id, folder, title, url, thought, added_ms FROM pages ORDER BY folder, added_ms DESC, id DESC",
            )
            .map_err(err)?
            .query_map([], |r| {
                Ok(Page {
                    id: r.get(0)?,
                    folder: r.get(1)?,
                    title: r.get(2)?,
                    url: r.get(3)?,
                    thought: r.get(4)?,
                    added_ms: r.get(5)?,
                })
            })
            .map_err(err)?
            .collect::<Result<_, _>>()
            .map_err(err)?;
        let adblock_off = self
            .conn
            .prepare("SELECT host FROM adblock_off ORDER BY host")
            .map_err(err)?
            .query_map([], |r| r.get(0))
            .map_err(err)?
            .collect::<Result<_, _>>()
            .map_err(err)?;
        Ok(BrowserData {
            spaces,
            tabs,
            folders,
            pages,
            adblock_off,
        })
    }

    /// Adds a space with one empty tab; returns the space id.
    pub fn add_space(&self, name: &str, color: &str, now_ms: i64) -> R<u32> {
        let name = check_name(name, "space")?;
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
        let name = check_name(name, "space")?;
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
        tx.execute(
            "DELETE FROM pages WHERE folder IN (SELECT id FROM folders WHERE space = ?1)",
            [id],
        )
        .map_err(err)?;
        tx.execute("DELETE FROM folders WHERE space = ?1", [id])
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
        remove_tab(&tx, id, now_ms)?;
        tx.commit().map_err(err)
    }

    /// Saves a tab's page into a folder of the tab's space, then closes the tab; returns the page id.
    pub fn save_tab(&self, tab: u32, to: SaveTo, thought: &str, now_ms: i64) -> R<u32> {
        let tx = self.conn.unchecked_transaction().map_err(err)?;
        let found: Option<(u32, String, String)> = tx
            .query_row(
                "SELECT space, url, title FROM tabs WHERE id = ?1",
                [tab],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )
            .optional()
            .map_err(err)?;
        let Some((space, url, title)) = found else {
            return Err("That tab no longer exists.".into());
        };
        if url.is_empty() {
            return Err("Open a page first.".into());
        }
        let folder = match to {
            SaveTo::Folder(id) => {
                let of: Option<u32> = tx
                    .query_row("SELECT space FROM folders WHERE id = ?1", [id], |r| {
                        r.get(0)
                    })
                    .optional()
                    .map_err(err)?;
                match of {
                    None => return Err("That folder no longer exists.".into()),
                    Some(s) if s != space => return Err("That folder is in another space.".into()),
                    Some(_) => id,
                }
            }
            SaveTo::New(name) => {
                let name = check_name(&name, "folder")?;
                let same: Option<u32> = tx
                    .query_row(
                        "SELECT id FROM folders WHERE space = ?1 AND name = ?2 COLLATE NOCASE",
                        params![space, name],
                        |r| r.get(0),
                    )
                    .optional()
                    .map_err(err)?;
                match same {
                    Some(id) => id,
                    None => {
                        tx.execute(
                            "INSERT INTO folders(space, name, ord) SELECT ?1, ?2, COALESCE(MAX(ord) + 1, 0) FROM folders WHERE space = ?1",
                            params![space, name],
                        )
                        .map_err(err)?;
                        tx.last_insert_rowid() as u32
                    }
                }
            }
        };
        tx.execute(
            "INSERT INTO pages(folder, title, url, thought, added_ms) VALUES (?1, ?2, ?3, ?4, ?5)",
            params![folder, title, url, thought, now_ms],
        )
        .map_err(err)?;
        let page = tx.last_insert_rowid() as u32;
        tx.execute(
            "UPDATE folders SET used_ms = ?1 WHERE id = ?2",
            params![now_ms, folder],
        )
        .map_err(err)?;
        remove_tab(&tx, tab, now_ms)?;
        tx.commit().map_err(err)?;
        Ok(page)
    }

    pub fn delete_page(&self, id: u32) -> R<()> {
        self.conn
            .execute("DELETE FROM pages WHERE id = ?1", [id])
            .map_err(err)?;
        Ok(())
    }

    pub fn rename_folder(&self, id: u32, name: &str) -> R<()> {
        let name = check_name(name, "folder")?;
        self.conn
            .execute(
                "UPDATE folders SET name = ?1 WHERE id = ?2",
                params![name, id],
            )
            .map_err(err)?;
        Ok(())
    }

    /// Deletes a folder and its pages.
    pub fn delete_folder(&self, id: u32) -> R<()> {
        let tx = self.conn.unchecked_transaction().map_err(err)?;
        tx.execute("DELETE FROM pages WHERE folder = ?1", [id])
            .map_err(err)?;
        tx.execute("DELETE FROM folders WHERE id = ?1", [id])
            .map_err(err)?;
        tx.commit().map_err(err)
    }

    pub fn set_seen(&self, id: u32, now_ms: i64) -> R<()> {
        self.conn
            .execute(
                // Strictly newer than every other tab, even when two calls share a millisecond.
                "UPDATE tabs SET seen_ms = MAX(?1, \
                    (SELECT COALESCE(MAX(seen_ms) + 1, ?1) FROM tabs WHERE id != ?2)) WHERE id = ?2",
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

    /// Switches the ad blocker off (`off`) or on for one host. The host is trimmed and lowercased; `www.` stays.
    pub fn set_adblock_off(&self, host: &str, off: bool) -> R<()> {
        let host = host.trim().to_lowercase();
        if host.is_empty() {
            return Err("No site to change.".into());
        }
        let sql = if off {
            "INSERT OR IGNORE INTO adblock_off(host) VALUES (?1)"
        } else {
            "DELETE FROM adblock_off WHERE host = ?1"
        };
        self.conn.execute(sql, params![host]).map_err(err)?;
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
    fn user_version_is_3() {
        let (_d, db) = db();
        let v: i64 = db
            .conn
            .query_row("PRAGMA user_version", [], |r| r.get(0))
            .unwrap();
        assert_eq!(v, 3);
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
    fn seen_is_strictly_increasing() {
        let (_d, db) = db();
        let a = db.data().unwrap().tabs[0].id;
        let s = db.data().unwrap().spaces[0].id;
        let b = db.add_tab(s, 1, "b", 1).unwrap();
        db.set_seen(a, 1_000_000_000_000_000).unwrap();
        db.set_seen(b, 1_000_000_000_000_000).unwrap();
        let d = db.data().unwrap();
        let seen = |id| d.tabs.iter().find(|t| t.id == id).unwrap().seen_ms;
        assert!(seen(b) > seen(a));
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

    fn first_tab(d: &BrowserDb) -> (u32, u32) {
        let t = d.data().unwrap().tabs.remove(0);
        (t.id, t.space)
    }
    fn open_page(d: &BrowserDb, id: u32, url: &str, title: &str) {
        d.set_page(id, Some(url), Some(title)).unwrap();
    }

    #[test]
    fn v1_database_upgrades_to_v2_and_keeps_tabs() {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path().join("browser.sqlite");
        let c = rusqlite::Connection::open(&p).unwrap();
        c.execute_batch(SCHEMA).unwrap();
        c.execute("UPDATE tabs SET url = 'https://a.com'", [])
            .unwrap();
        drop(c);
        let data = BrowserDb::open(&p).unwrap().data().unwrap();
        assert_eq!(data.tabs.len(), 1);
        assert_eq!(data.tabs[0].url, "https://a.com");
        assert!(data.folders.is_empty() && data.pages.is_empty());
    }

    #[test]
    fn v2_database_upgrades_to_v3_and_keeps_data() {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path().join("browser.sqlite");
        let c = rusqlite::Connection::open(&p).unwrap();
        c.execute_batch(SCHEMA).unwrap();
        c.execute_batch(SCHEMA_V2).unwrap();
        c.execute("UPDATE tabs SET url = 'https://a.com'", [])
            .unwrap();
        c.execute(
            "INSERT INTO folders(space, name, ord) VALUES (1, 'F', 0)",
            [],
        )
        .unwrap();
        c.execute(
            "INSERT INTO pages(folder, title, url, added_ms) VALUES (1, 'T', 'https://b.com', 5)",
            [],
        )
        .unwrap();
        drop(c);
        let data = BrowserDb::open(&p).unwrap().data().unwrap();
        assert_eq!(data.tabs[0].url, "https://a.com");
        assert_eq!((data.folders.len(), data.pages.len()), (1, 1));
        assert!(data.adblock_off.is_empty());
    }

    #[test]
    fn adblock_off_round_trip_is_sorted() {
        let (_d, db) = db();
        db.set_adblock_off("b.com", true).unwrap();
        db.set_adblock_off("a.com", true).unwrap();
        db.set_adblock_off("a.com", true).unwrap();
        assert_eq!(db.data().unwrap().adblock_off, ["a.com", "b.com"]);
        db.set_adblock_off("a.com", false).unwrap();
        db.set_adblock_off("zzz.com", false).unwrap();
        assert_eq!(db.data().unwrap().adblock_off, ["b.com"]);
    }

    #[test]
    fn adblock_host_is_trimmed_and_lowercased_but_keeps_www() {
        let (_d, db) = db();
        db.set_adblock_off("  WWW.Example.COM ", true).unwrap();
        assert_eq!(db.data().unwrap().adblock_off, ["www.example.com"]);
        db.set_adblock_off("www.EXAMPLE.com", false).unwrap();
        assert!(db.data().unwrap().adblock_off.is_empty());
    }

    #[test]
    fn adblock_empty_host_is_refused() {
        let (_d, db) = db();
        assert_eq!(
            db.set_adblock_off("  ", true),
            Err("No site to change.".to_string())
        );
    }

    #[test]
    fn upgrade_batches_are_atomic() {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path().join("browser.sqlite");
        let c = rusqlite::Connection::open(&p).unwrap();
        c.execute_batch(SCHEMA).unwrap();
        // A stray `pages` table makes the second statement of the v2 batch fail.
        c.execute_batch("CREATE TABLE pages(x)").unwrap();
        drop(c);
        assert!(BrowserDb::open(&p).is_err());
        let c = rusqlite::Connection::open(&p).unwrap();
        let v: i64 = c
            .query_row("PRAGMA user_version", [], |r| r.get(0))
            .unwrap();
        let folders: i64 = c
            .query_row(
                "SELECT COUNT(*) FROM sqlite_master WHERE name = 'folders'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!((v, folders), (1, 0));
    }

    #[test]
    fn save_to_new_folder_creates_it_and_closes_the_tab() {
        let (_d, db) = db();
        let (t, s) = first_tab(&db);
        let t2 = db.add_tab(s, 1, "keep", 1).unwrap();
        open_page(&db, t, "https://a.com", "A");
        let id = db
            .save_tab(t, SaveTo::New(" Recipes ".into()), "yum", 50)
            .unwrap();
        let data = db.data().unwrap();
        assert_eq!(data.folders.len(), 1);
        assert_eq!(
            (data.folders[0].name.as_str(), data.folders[0].space),
            ("Recipes", s)
        );
        assert_eq!(data.pages.len(), 1);
        let p = &data.pages[0];
        assert_eq!(
            (
                p.id,
                p.folder,
                p.title.as_str(),
                p.url.as_str(),
                p.thought.as_str(),
                p.added_ms
            ),
            (id, data.folders[0].id, "A", "https://a.com", "yum", 50)
        );
        assert_eq!(data.tabs.iter().map(|t| t.id).collect::<Vec<_>>(), [t2]);
    }

    #[test]
    fn save_to_existing_folder_by_name_reuses_it() {
        let (_d, db) = db();
        let (t, s) = first_tab(&db);
        let t2 = db.add_tab(s, 1, "https://b.com", 1).unwrap();
        open_page(&db, t, "https://a.com", "A");
        db.save_tab(t, SaveTo::New("Recipes".into()), "", 1)
            .unwrap();
        db.save_tab(t2, SaveTo::New("rECIPES".into()), "", 2)
            .unwrap();
        let data = db.data().unwrap();
        assert_eq!(data.folders.len(), 1);
        assert_eq!(data.pages.len(), 2);
    }

    #[test]
    fn new_folders_get_the_next_order_in_their_space() {
        let (_d, db) = db();
        let (t, s) = first_tab(&db);
        let t2 = db.add_tab(s, 1, "https://b.com", 1).unwrap();
        open_page(&db, t, "https://a.com", "A");
        db.save_tab(t, SaveTo::New("One".into()), "", 1).unwrap();
        db.save_tab(t2, SaveTo::New("Two".into()), "", 2).unwrap();
        let names: Vec<_> = db
            .data()
            .unwrap()
            .folders
            .into_iter()
            .map(|f| f.name)
            .collect();
        assert_eq!(names, ["One", "Two"]);
    }

    #[test]
    fn save_marks_the_folder_used() {
        let (_d, db) = db();
        let (t, _) = first_tab(&db);
        open_page(&db, t, "https://a.com", "A");
        db.save_tab(t, SaveTo::New("R".into()), "", 1234).unwrap();
        assert_eq!(db.data().unwrap().folders[0].used_ms, 1234);
    }

    #[test]
    fn saving_the_last_tab_leaves_an_empty_tab() {
        let (_d, db) = db();
        let (t, s) = first_tab(&db);
        open_page(&db, t, "https://a.com", "A");
        db.save_tab(t, SaveTo::New("R".into()), "", 77).unwrap();
        let tabs = db.data().unwrap().tabs;
        assert_eq!(tabs.len(), 1);
        assert_ne!(tabs[0].id, t);
        assert_eq!(
            (tabs[0].space, tabs[0].url.as_str(), tabs[0].seen_ms),
            (s, "", 77)
        );
    }

    #[test]
    fn saving_an_empty_tab_is_refused() {
        let (_d, db) = db();
        let (t, _) = first_tab(&db);
        let before = db.data().unwrap();
        assert_eq!(
            db.save_tab(t, SaveTo::New("R".into()), "", 1),
            Err("Open a page first.".to_string())
        );
        assert_eq!(
            db.save_tab(999, SaveTo::New("R".into()), "", 1),
            Err("That tab no longer exists.".to_string())
        );
        assert_eq!(db.data().unwrap(), before);
    }

    #[test]
    fn saving_to_another_spaces_folder_is_refused() {
        let (_d, db) = db();
        let (t, _) = first_tab(&db);
        open_page(&db, t, "https://a.com", "A");
        let s2 = db.add_space("School", "red", 1).unwrap();
        let t2 = db.add_tab(s2, 1, "https://b.com", 1).unwrap();
        db.save_tab(t2, SaveTo::New("R".into()), "", 1).unwrap();
        let f = db.data().unwrap().folders[0].id;
        let before = db.data().unwrap();
        assert_eq!(
            db.save_tab(t, SaveTo::Folder(f), "", 2),
            Err("That folder is in another space.".to_string())
        );
        assert_eq!(db.data().unwrap(), before);
    }

    #[test]
    fn pages_are_newest_first() {
        let (_d, db) = db();
        let (t, s) = first_tab(&db);
        open_page(&db, t, "https://a.com", "A");
        db.save_tab(t, SaveTo::New("R".into()), "", 10).unwrap();
        let f = db.data().unwrap().folders[0].id;
        for (url, at) in [("https://b.com", 30), ("https://c.com", 20)] {
            let id = db.add_tab(s, 0, url, 1).unwrap();
            db.save_tab(id, SaveTo::Folder(f), "", at).unwrap();
        }
        let got: Vec<_> = db
            .data()
            .unwrap()
            .pages
            .into_iter()
            .map(|p| p.added_ms)
            .collect();
        assert_eq!(got, [30, 20, 10]);
    }

    #[test]
    fn delete_page_and_rename_and_delete_folder() {
        let (_d, db) = db();
        let (t, s) = first_tab(&db);
        open_page(&db, t, "https://a.com", "A");
        let p1 = db.save_tab(t, SaveTo::New("R".into()), "", 1).unwrap();
        let t2 = db.add_tab(s, 0, "https://b.com", 1).unwrap();
        let f = db.data().unwrap().folders[0].id;
        db.save_tab(t2, SaveTo::Folder(f), "", 2).unwrap();
        db.delete_page(p1).unwrap();
        assert_eq!(db.data().unwrap().pages.len(), 1);
        db.rename_folder(f, " Food ").unwrap();
        assert_eq!(db.data().unwrap().folders[0].name, "Food");
        db.delete_folder(f).unwrap();
        let d = db.data().unwrap();
        assert!(d.folders.is_empty() && d.pages.is_empty());
    }

    #[test]
    fn delete_space_removes_its_folders_and_pages() {
        let (_d, db) = db();
        let s2 = db.add_space("School", "red", 1).unwrap();
        let t = db.add_tab(s2, 0, "https://b.com", 1).unwrap();
        db.save_tab(t, SaveTo::New("R".into()), "", 1).unwrap();
        db.delete_space(s2).unwrap();
        let d = db.data().unwrap();
        assert!(d.folders.is_empty() && d.pages.is_empty());
    }

    #[test]
    fn folder_names_are_checked() {
        let (_d, db) = db();
        let (t, _) = first_tab(&db);
        open_page(&db, t, "https://a.com", "A");
        assert_eq!(
            db.save_tab(t, SaveTo::New("  ".into()), "", 1),
            Err("A folder needs a name.".to_string())
        );
        assert_eq!(
            db.save_tab(t, SaveTo::New("a".repeat(41)), "", 1),
            Err("A folder name can have 40 letters at most.".to_string())
        );
        db.save_tab(t, SaveTo::New("R".into()), "", 1).unwrap();
        let f = db.data().unwrap().folders[0].id;
        assert!(db.rename_folder(f, "").is_err());
        assert!(db.rename_folder(f, &"a".repeat(41)).is_err());
    }
}
