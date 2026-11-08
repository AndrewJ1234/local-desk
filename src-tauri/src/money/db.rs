//! money.sqlite: logged purchases, account names, the monthly budget (spec 2026-11-08 step 5).
//! Privacy-critical: only this module opens or writes the file. Nothing here touches the network.
use chrono::NaiveDate;
use serde::{Deserialize, Serialize};
use std::path::Path;

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Entry {
    pub id: i64,
    pub day: String,
    /// `HH:MM` when it was logged.
    pub time: String,
    pub item: String,
    pub cents: i64,
    pub account: String,
}

#[derive(Deserialize, Clone, Debug)]
pub struct NewEntry {
    pub day: String,
    pub item: String,
    pub cents: i64,
    pub account: String,
}

pub struct MoneyDb {
    conn: rusqlite::Connection,
}

type R<T> = Result<T, String>;

fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}

const SCHEMA: &str = "
CREATE TABLE entries(id INTEGER PRIMARY KEY, day TEXT NOT NULL, time TEXT NOT NULL, item TEXT NOT NULL,
  cents INTEGER NOT NULL, account TEXT NOT NULL DEFAULT '');
CREATE INDEX entries_day ON entries(day);
CREATE TABLE accounts(name TEXT PRIMARY KEY, sort INTEGER NOT NULL);
CREATE TABLE meta(key TEXT PRIMARY KEY, value TEXT NOT NULL);
PRAGMA user_version = 1;
";

/// $1,000,000 — larger is a mistake in speech, not a purchase.
pub const MAX_CENTS: i64 = 100_000_000;

/// Checks one row; returns the parsed day.
pub fn check(e: &NewEntry, today: NaiveDate) -> R<NaiveDate> {
    let day = crate::habits::parse_day(&e.day)?;
    if day > today {
        return Err(format!("{} is in the future", e.day));
    }
    if e.cents <= 0 || e.cents > MAX_CENTS {
        return Err(format!("price out of range for {:?}", e.item));
    }
    let n = e.item.trim().chars().count();
    if n == 0 || n > 200 {
        return Err("a product needs 1 to 200 characters".into());
    }
    if e.account.chars().count() > 100 {
        return Err("account name too long".into());
    }
    Ok(day)
}

impl MoneyDb {
    pub fn open(path: &Path) -> R<MoneyDb> {
        let conn = rusqlite::Connection::open(path).map_err(err)?;
        let version: i64 = conn
            .query_row("PRAGMA user_version", [], |r| r.get(0))
            .map_err(err)?;
        if version == 0 {
            conn.execute_batch(SCHEMA).map_err(err)?;
        }
        Ok(MoneyDb { conn })
    }

    /// All rows or none: one bad row stops the whole save.
    pub fn add(&mut self, rows: &[NewEntry], today: NaiveDate, time: &str) -> R<()> {
        for e in rows {
            check(e, today)?;
        }
        let tx = self.conn.transaction().map_err(err)?;
        for e in rows {
            tx.execute(
                "INSERT INTO entries(day, time, item, cents, account) VALUES (?1, ?2, ?3, ?4, ?5)",
                rusqlite::params![e.day, time, e.item.trim(), e.cents, e.account.trim()],
            )
            .map_err(err)?;
        }
        tx.commit().map_err(err)
    }

    pub fn delete(&self, id: i64) -> R<()> {
        self.conn
            .execute("DELETE FROM entries WHERE id = ?1", [id])
            .map_err(err)?;
        Ok(())
    }

    pub fn entries(&self, from: NaiveDate, to: NaiveDate) -> R<Vec<Entry>> {
        let mut st = self
            .conn
            .prepare(
                "SELECT id, day, time, item, cents, account FROM entries
                 WHERE day BETWEEN ?1 AND ?2 ORDER BY day DESC, time DESC, id DESC",
            )
            .map_err(err)?;
        st.query_map([from.to_string(), to.to_string()], |r| {
            Ok(Entry {
                id: r.get(0)?,
                day: r.get(1)?,
                time: r.get(2)?,
                item: r.get(3)?,
                cents: r.get(4)?,
                account: r.get(5)?,
            })
        })
        .map_err(err)?
        .collect::<Result<_, _>>()
        .map_err(err)
    }

    pub fn accounts(&self) -> R<Vec<String>> {
        let mut st = self
            .conn
            .prepare("SELECT name FROM accounts ORDER BY sort")
            .map_err(err)?;
        st.query_map([], |r| r.get(0))
            .map_err(err)?
            .collect::<Result<_, _>>()
            .map_err(err)
    }

    /// Replaces the list; blank and repeated names are dropped. Old rows keep their account text.
    pub fn set_accounts(&mut self, names: &[String]) -> R<()> {
        let tx = self.conn.transaction().map_err(err)?;
        tx.execute("DELETE FROM accounts", []).map_err(err)?;
        for (i, n) in names
            .iter()
            .map(|n| n.trim())
            .filter(|n| !n.is_empty())
            .enumerate()
        {
            if n.chars().count() > 100 {
                return Err("account name too long".into());
            }
            tx.execute(
                "INSERT OR IGNORE INTO accounts(name, sort) VALUES (?1, ?2)",
                rusqlite::params![n, i as i64],
            )
            .map_err(err)?;
        }
        tx.commit().map_err(err)
    }

    pub fn budget(&self) -> R<Option<i64>> {
        let v: Option<String> = self
            .conn
            .query_row(
                "SELECT value FROM meta WHERE key = 'budget_cents'",
                [],
                |r| r.get(0),
            )
            .ok();
        Ok(v.and_then(|v| v.parse().ok()))
    }

    pub fn set_budget(&self, cents: Option<i64>) -> R<()> {
        match cents {
            Some(c) if c <= 0 || c > MAX_CENTS => Err("budget out of range".into()),
            Some(c) => self
                .conn
                .execute(
                    "INSERT OR REPLACE INTO meta(key, value) VALUES ('budget_cents', ?1)",
                    [c.to_string()],
                )
                .map(|_| ())
                .map_err(err),
            None => self
                .conn
                .execute("DELETE FROM meta WHERE key = 'budget_cents'", [])
                .map(|_| ())
                .map_err(err),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn db() -> (tempfile::TempDir, MoneyDb) {
        let dir = tempfile::tempdir().unwrap();
        let db = MoneyDb::open(&dir.path().join("money.sqlite")).unwrap();
        (dir, db)
    }
    fn d(s: &str) -> NaiveDate {
        NaiveDate::parse_from_str(s, "%Y-%m-%d").unwrap()
    }
    fn row(day: &str, item: &str, cents: i64, account: &str) -> NewEntry {
        NewEntry {
            day: day.into(),
            item: item.into(),
            cents,
            account: account.into(),
        }
    }
    const TODAY: &str = "2026-11-08";

    #[test]
    fn add_and_read_back_newest_first() {
        let (_t, mut db) = db();
        db.add(
            &[
                row("2026-11-03", "Target", 2340, "Chase"),
                row("2026-11-07", " Uber ", 1800, "Amex"),
            ],
            d(TODAY),
            "21:10",
        )
        .unwrap();
        let es = db.entries(d("2026-11-01"), d("2026-11-30")).unwrap();
        assert_eq!(es.len(), 2);
        assert_eq!(
            (es[0].item.as_str(), es[0].cents, es[0].time.as_str()),
            ("Uber", 1800, "21:10")
        );
        assert_eq!(es[1].day, "2026-11-03");
        assert!(
            db.entries(d("2026-10-01"), d("2026-10-31"))
                .unwrap()
                .is_empty()
        );
        db.delete(es[0].id).unwrap();
        assert_eq!(
            db.entries(d("2026-11-01"), d("2026-11-30")).unwrap().len(),
            1
        );
    }

    #[test]
    fn one_bad_row_saves_nothing() {
        let (_t, mut db) = db();
        for bad in [
            row("2026-11-09", "Tomorrow", 100, ""),
            row(TODAY, "Free", 0, ""),
            row(TODAY, "Negative", -5, ""),
            row(TODAY, "Huge", MAX_CENTS + 1, ""),
            row(TODAY, "  ", 100, ""),
            row("11/08/2026", "Bad day", 100, ""),
        ] {
            assert!(
                db.add(&[row(TODAY, "Fine", 100, ""), bad], d(TODAY), "09:00")
                    .is_err()
            );
        }
        assert!(db.entries(d("2000-01-01"), d(TODAY)).unwrap().is_empty());
    }

    #[test]
    fn accounts_and_budget() {
        let (_t, mut db) = db();
        db.set_accounts(&[
            "Chase checking".into(),
            " ".into(),
            "Amex Gold".into(),
            "Amex Gold".into(),
        ])
        .unwrap();
        assert_eq!(db.accounts().unwrap(), vec!["Chase checking", "Amex Gold"]);
        assert_eq!(db.budget().unwrap(), None);
        db.set_budget(Some(200_000)).unwrap();
        assert_eq!(db.budget().unwrap(), Some(200_000));
        assert!(db.set_budget(Some(0)).is_err());
        db.set_budget(None).unwrap();
        assert_eq!(db.budget().unwrap(), None);
    }
}
