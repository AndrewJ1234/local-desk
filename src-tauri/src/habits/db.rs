//! habits.sqlite: habit definitions, marks, daily screen-time totals, block list.
//! Privacy-critical: only this module opens or writes the file. Not derived data.
use chrono::NaiveDate;
use serde::{Deserialize, Serialize};
use std::path::Path;

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Marked,
    Measured,
}
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Rhythm {
    Daily,
    Weekly,
}
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Direction {
    Less,
    Limit,
    More,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Habit {
    pub id: i64,
    pub name: String,
    pub note: String,
    pub kind: Kind,
    pub rhythm: Rhythm,
    pub goal: u32,
    pub direction: Option<Direction>,
    pub limit_min: Option<u32>,
    pub targets: Vec<String>,
    pub archived: bool,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct UsageRow {
    pub day: String,
    pub app: String,
    /// A registrable domain or, for "big-app · Code" rows, a project folder name.
    pub domain: String,
    pub seconds: u32,
}

pub struct HabitsDb {
    conn: rusqlite::Connection,
}

type R<T> = Result<T, String>;

fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}

const SCHEMA: &str = "
CREATE TABLE habits(id INTEGER PRIMARY KEY, name TEXT NOT NULL, note TEXT NOT NULL, kind TEXT NOT NULL,
  rhythm TEXT NOT NULL, goal INTEGER NOT NULL, direction TEXT, limit_min INTEGER, targets TEXT NOT NULL,
  sort INTEGER NOT NULL, archived INTEGER NOT NULL DEFAULT 0);
CREATE TABLE marks(habit INTEGER NOT NULL, day TEXT NOT NULL, PRIMARY KEY(habit, day));
CREATE TABLE usage(day TEXT NOT NULL, app TEXT NOT NULL, domain TEXT NOT NULL DEFAULT '',
  seconds INTEGER NOT NULL, PRIMARY KEY(day, app, domain));
CREATE TABLE blocklist(domain TEXT PRIMARY KEY);
PRAGMA user_version = 1;
";

/// Sites never recorded, not even as a visit (vision §8.7). Owner-editable.
const DEFAULT_BLOCKLIST: &[&str] = &[
    "chase.com",
    "bankofamerica.com",
    "wellsfargo.com",
    "citi.com",
    "capitalone.com",
    "americanexpress.com",
    "discover.com",
    "usbank.com",
    "schwab.com",
    "fidelity.com",
    "vanguard.com",
    "robinhood.com",
    "etrade.com",
    "paypal.com",
    "venmo.com",
    "stripe.com",
    "mychart.org",
    "kaiserpermanente.org",
    "1password.com",
    "bitwarden.com",
    "lastpass.com",
    "dashlane.com",
];

fn seed() -> Vec<Habit> {
    let marked = |name: &str, note: &str, rhythm, goal| Habit {
        id: 0,
        name: name.into(),
        note: note.into(),
        kind: Kind::Marked,
        rhythm,
        goal,
        direction: None,
        limit_min: None,
        targets: vec![],
        archived: false,
    };
    let measured = |name: &str, dir, limit, targets: &[&str]| Habit {
        id: 0,
        name: name.into(),
        note: String::new(),
        kind: Kind::Measured,
        rhythm: Rhythm::Daily,
        goal: 0,
        direction: Some(dir),
        limit_min: limit,
        targets: targets.iter().map(|t| t.to_string()).collect(),
        archived: false,
    };
    vec![
        marked("Active", "Walk, run, gym, sport", Rhythm::Daily, 5),
        marked("Stretching", "Hips and mobility", Rhythm::Daily, 7),
        marked("Skincare", "", Rhythm::Daily, 7),
        marked("Eye heat pad", "", Rhythm::Weekly, 1),
        measured("Instagram", Direction::Less, None, &["instagram.com"]),
        measured("X", Direction::Limit, Some(30), &["x.com", "twitter.com"]),
        measured(
            "Coding",
            Direction::More,
            None,
            &["Code", "Terminal", "iTerm2", "big-app · Code"],
        ),
    ]
}

fn to_text<T: Serialize>(v: &T) -> String {
    serde_json::to_value(v)
        .ok()
        .and_then(|v| v.as_str().map(str::to_string))
        .unwrap_or_default()
}
fn from_text<T: serde::de::DeserializeOwned>(s: &str) -> rusqlite::Result<T> {
    serde_json::from_value(serde_json::Value::String(s.into())).map_err(|e| {
        rusqlite::Error::FromSqlConversionFailure(0, rusqlite::types::Type::Text, Box::new(e))
    })
}

impl HabitsDb {
    /// Opens (creating and seeding on first open) the habits database.
    pub fn open(path: &Path) -> R<HabitsDb> {
        let conn = rusqlite::Connection::open(path).map_err(err)?;
        let version: i64 = conn
            .query_row("PRAGMA user_version", [], |r| r.get(0))
            .map_err(err)?;
        let db = HabitsDb { conn };
        if version == 0 {
            db.conn.execute_batch(SCHEMA).map_err(err)?;
            for h in seed() {
                db.save(&h)?;
            }
            db.set_blocklist(
                &DEFAULT_BLOCKLIST
                    .iter()
                    .map(|s| s.to_string())
                    .collect::<Vec<_>>(),
            )?;
        }
        Ok(db)
    }

    pub fn habits(&self) -> R<Vec<Habit>> {
        let mut st = self
            .conn
            .prepare(
                "SELECT id, name, note, kind, rhythm, goal, direction, limit_min, targets, archived
                 FROM habits WHERE archived = 0 ORDER BY sort, id",
            )
            .map_err(err)?;
        st.query_map([], |r| {
            let dir: Option<String> = r.get(6)?;
            let targets: String = r.get(8)?;
            Ok(Habit {
                id: r.get(0)?,
                name: r.get(1)?,
                note: r.get(2)?,
                kind: from_text(&r.get::<_, String>(3)?)?,
                rhythm: from_text(&r.get::<_, String>(4)?)?,
                goal: r.get(5)?,
                direction: dir.map(|d| from_text(&d)).transpose()?,
                limit_min: r.get(7)?,
                targets: serde_json::from_str(&targets).unwrap_or_default(),
                archived: r.get::<_, i64>(9)? != 0,
            })
        })
        .map_err(err)?
        .collect::<Result<_, _>>()
        .map_err(err)
    }

    /// `id == 0` inserts at the end of the list; otherwise updates in place.
    pub fn save(&self, h: &Habit) -> R<i64> {
        let targets = serde_json::to_string(&h.targets).map_err(err)?;
        let dir = h.direction.as_ref().map(to_text);
        if h.id == 0 {
            self.conn
                .execute(
                    "INSERT INTO habits(name, note, kind, rhythm, goal, direction, limit_min, targets, sort, archived)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, (SELECT coalesce(max(sort), 0) + 1 FROM habits), ?9)",
                    rusqlite::params![h.name, h.note, to_text(&h.kind), to_text(&h.rhythm), h.goal, dir, h.limit_min, targets, h.archived],
                )
                .map_err(err)?;
            Ok(self.conn.last_insert_rowid())
        } else {
            self.conn
                .execute(
                    "UPDATE habits SET name=?2, note=?3, kind=?4, rhythm=?5, goal=?6, direction=?7, limit_min=?8,
                     targets=?9, archived=?10 WHERE id=?1",
                    rusqlite::params![h.id, h.name, h.note, to_text(&h.kind), to_text(&h.rhythm), h.goal, dir, h.limit_min, targets, h.archived],
                )
                .map_err(err)?;
            Ok(h.id)
        }
    }

    /// Hides a habit; its marks stay so history is kept.
    pub fn archive(&self, id: i64) -> R<()> {
        self.conn
            .execute("UPDATE habits SET archived = 1 WHERE id = ?1", [id])
            .map_err(err)?;
        Ok(())
    }

    /// Removes a habit and all its marks for good.
    pub fn delete(&self, id: i64) -> R<()> {
        let tx = self.conn.unchecked_transaction().map_err(err)?;
        tx.execute("DELETE FROM marks WHERE habit = ?1", [id]).map_err(err)?;
        tx.execute("DELETE FROM habits WHERE id = ?1", [id]).map_err(err)?;
        tx.commit().map_err(err)
    }

    pub fn mark(&self, id: i64, day: NaiveDate, on: bool, today: NaiveDate) -> R<()> {
        if day > today {
            return Err("future day".into());
        }
        let sql = if on {
            "INSERT OR IGNORE INTO marks(habit, day) VALUES (?1, ?2)"
        } else {
            "DELETE FROM marks WHERE habit = ?1 AND day = ?2"
        };
        self.conn
            .execute(sql, rusqlite::params![id, day.to_string()])
            .map_err(err)?;
        Ok(())
    }

    pub fn marks(&self, from: NaiveDate, to: NaiveDate) -> R<Vec<(i64, String)>> {
        let mut st = self
            .conn
            .prepare("SELECT habit, day FROM marks WHERE day BETWEEN ?1 AND ?2 ORDER BY day, habit")
            .map_err(err)?;
        st.query_map([from.to_string(), to.to_string()], |r| {
            Ok((r.get(0)?, r.get(1)?))
        })
        .map_err(err)?
        .collect::<Result<_, _>>()
        .map_err(err)
    }

    /// Adds seconds to the day's total. A blocked domain is dropped here, before any write.
    pub fn add_usage(&self, day: NaiveDate, app: &str, domain: Option<&str>, secs: u32) -> R<()> {
        let domain = domain.unwrap_or("");
        if !domain.is_empty() {
            let blocked: bool = self
                .conn
                .query_row(
                    "SELECT EXISTS(SELECT 1 FROM blocklist WHERE domain = ?1)",
                    [domain],
                    |r| r.get(0),
                )
                .map_err(err)?;
            if blocked {
                return Ok(());
            }
        }
        self.conn
            .execute(
                "INSERT INTO usage(day, app, domain, seconds) VALUES (?1, ?2, ?3, ?4)
                 ON CONFLICT(day, app, domain) DO UPDATE SET seconds = seconds + excluded.seconds",
                rusqlite::params![day.to_string(), app, domain, secs],
            )
            .map_err(err)?;
        Ok(())
    }

    pub fn usage(&self, from: NaiveDate, to: NaiveDate) -> R<Vec<UsageRow>> {
        let mut st = self
            .conn
            .prepare("SELECT day, app, domain, seconds FROM usage WHERE day BETWEEN ?1 AND ?2 ORDER BY day, app, domain")
            .map_err(err)?;
        st.query_map([from.to_string(), to.to_string()], |r| {
            Ok(UsageRow {
                day: r.get(0)?,
                app: r.get(1)?,
                domain: r.get(2)?,
                seconds: r.get(3)?,
            })
        })
        .map_err(err)?
        .collect::<Result<_, _>>()
        .map_err(err)
    }

    pub fn delete_usage_day(&self, day: NaiveDate) -> R<()> {
        self.conn
            .execute("DELETE FROM usage WHERE day = ?1", [day.to_string()])
            .map_err(err)?;
        Ok(())
    }

    pub fn blocklist(&self) -> R<Vec<String>> {
        let mut st = self
            .conn
            .prepare("SELECT domain FROM blocklist ORDER BY domain")
            .map_err(err)?;
        st.query_map([], |r| r.get(0))
            .map_err(err)?
            .collect::<Result<_, _>>()
            .map_err(err)
    }

    pub fn set_blocklist(&self, domains: &[String]) -> R<()> {
        let tx = self.conn.unchecked_transaction().map_err(err)?;
        tx.execute("DELETE FROM blocklist", []).map_err(err)?;
        for d in domains {
            // Same form the recorder compares against: "https://www.MyBank.com/x" → "mybank.com".
            let d = d.trim();
            let url = if d.contains("://") {
                d.to_string()
            } else {
                format!("https://{d}")
            };
            if let Some(d) = crate::habits::sample::registrable_domain(&url) {
                tx.execute("INSERT OR IGNORE INTO blocklist(domain) VALUES (?1)", [d])
                    .map_err(err)?;
            }
        }
        tx.commit().map_err(err)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn d(s: &str) -> NaiveDate {
        NaiveDate::parse_from_str(s, "%Y-%m-%d").unwrap()
    }
    fn open() -> (tempfile::TempDir, HabitsDb) {
        let t = tempfile::tempdir().unwrap();
        let db = HabitsDb::open(&t.path().join("habits.sqlite")).unwrap();
        (t, db)
    }

    #[test]
    fn seeds_the_owner_habits_once() {
        let t = tempfile::tempdir().unwrap();
        let p = t.path().join("habits.sqlite");
        let names: Vec<String> = HabitsDb::open(&p)
            .unwrap()
            .habits()
            .unwrap()
            .into_iter()
            .map(|h| h.name)
            .collect();
        assert_eq!(
            names,
            [
                "Active",
                "Stretching",
                "Skincare",
                "Eye heat pad",
                "Instagram",
                "X",
                "Coding"
            ]
        );
        assert_eq!(HabitsDb::open(&p).unwrap().habits().unwrap().len(), 7);
        let x = HabitsDb::open(&p)
            .unwrap()
            .habits()
            .unwrap()
            .into_iter()
            .find(|h| h.name == "X")
            .unwrap();
        assert_eq!(
            (x.direction, x.limit_min),
            (Some(Direction::Limit), Some(30))
        );
        assert_eq!(x.targets, ["x.com", "twitter.com"]);
    }

    #[test]
    fn blocked_domain_leaves_no_row() {
        let (_t, db) = open();
        db.add_usage(d("2026-11-08"), "Safari", Some("chase.com"), 5)
            .unwrap();
        assert!(
            db.usage(d("2026-11-01"), d("2026-11-30"))
                .unwrap()
                .is_empty()
        );
        let n: i64 = db
            .conn
            .query_row("SELECT count(*) FROM usage", [], |r| r.get(0))
            .unwrap();
        assert_eq!(n, 0);
    }

    #[test]
    fn usage_adds_up_per_day_app_domain() {
        let (_t, db) = open();
        db.add_usage(d("2026-11-08"), "Safari", Some("x.com"), 5)
            .unwrap();
        db.add_usage(d("2026-11-08"), "Safari", Some("x.com"), 5)
            .unwrap();
        db.add_usage(d("2026-11-09"), "Safari", Some("x.com"), 5)
            .unwrap();
        db.add_usage(d("2026-11-08"), "Terminal", None, 5).unwrap();
        let rows = db.usage(d("2026-11-08"), d("2026-11-08")).unwrap();
        assert_eq!(rows.len(), 2);
        assert!(rows.contains(&UsageRow {
            day: "2026-11-08".into(),
            app: "Safari".into(),
            domain: "x.com".into(),
            seconds: 10
        }));
        db.delete_usage_day(d("2026-11-08")).unwrap();
        assert!(
            db.usage(d("2026-11-08"), d("2026-11-08"))
                .unwrap()
                .is_empty()
        );
        assert_eq!(db.usage(d("2026-11-09"), d("2026-11-09")).unwrap().len(), 1);
    }

    #[test]
    fn marks_and_archive() {
        let (_t, db) = open();
        let id = db.habits().unwrap()[0].id;
        let today = d("2026-11-08");
        assert_eq!(
            db.mark(id, d("2026-11-09"), true, today),
            Err("future day".into())
        );
        db.mark(id, today, true, today).unwrap();
        db.mark(id, d("2026-11-07"), true, today).unwrap();
        db.mark(id, d("2026-11-07"), false, today).unwrap();
        assert_eq!(
            db.marks(d("2026-11-01"), today).unwrap(),
            vec![(id, "2026-11-08".to_string())]
        );
        db.archive(id).unwrap();
        assert!(db.habits().unwrap().iter().all(|h| h.id != id));
        assert_eq!(db.marks(d("2026-11-01"), today).unwrap().len(), 1);
    }

    #[test]
    fn delete_removes_the_habit_and_its_marks() {
        let (_t, db) = open();
        let hs = db.habits().unwrap();
        let (gone, kept) = (hs[0].id, hs[1].id);
        let today = d("2026-11-08");
        db.mark(gone, today, true, today).unwrap();
        db.mark(kept, today, true, today).unwrap();
        db.delete(gone).unwrap();
        assert!(db.habits().unwrap().iter().all(|h| h.id != gone));
        assert_eq!(
            db.marks(d("2026-11-01"), today).unwrap(),
            vec![(kept, "2026-11-08".to_string())]
        );
    }

    #[test]
    fn save_inserts_and_updates() {
        let (_t, db) = open();
        let mut h = db.habits().unwrap()[0].clone();
        h.id = 0;
        h.name = "Reading".into();
        let id = db.save(&h).unwrap();
        h.id = id;
        h.goal = 3;
        db.save(&h).unwrap();
        let got = db
            .habits()
            .unwrap()
            .into_iter()
            .find(|x| x.id == id)
            .unwrap();
        assert_eq!(got, h);
        assert_eq!(db.habits().unwrap().last().unwrap().id, id);
    }

    #[test]
    fn blocklist_entries_are_reduced_to_the_site_name() {
        let (_t, db) = open();
        db.set_blocklist(&[
            "https://www.MyBank.com/login".into(),
            "www.health.org".into(),
        ])
        .unwrap();
        assert_eq!(db.blocklist().unwrap(), ["health.org", "mybank.com"]);
        db.add_usage(d("2026-11-08"), "Google Chrome", Some("mybank.com"), 5)
            .unwrap();
        assert!(
            db.usage(d("2026-11-08"), d("2026-11-08"))
                .unwrap()
                .is_empty()
        );
    }

    #[test]
    fn blocklist_replace() {
        let (_t, db) = open();
        assert!(db.blocklist().unwrap().contains(&"chase.com".to_string()));
        db.set_blocklist(&["a.com".into(), "b.com".into()]).unwrap();
        assert_eq!(db.blocklist().unwrap(), ["a.com", "b.com"]);
    }
}
