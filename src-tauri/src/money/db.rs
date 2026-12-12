//! money.sqlite: purchases, account names, the monthly budget (step 5 part 1); trades and the
//! last price per ticker (part 2). Privacy-critical: only this module opens or writes the file.
//! Nothing here touches the network.
use chrono::{NaiveDate, NaiveDateTime};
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
    /// Who owes the owner this money; "" = nobody.
    pub owed_by: String,
}

#[derive(Deserialize, Clone, Debug)]
pub struct NewEntry {
    pub day: String,
    pub item: String,
    pub cents: i64,
    pub account: String,
    #[serde(default)]
    pub owed_by: String,
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum TradeKind {
    Buy,
    Sell,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Trade {
    pub id: i64,
    /// `YYYY-MM-DD HH:MM`, local time.
    pub at: String,
    pub kind: TradeKind,
    pub ticker: String,
    /// Shares in 1/10,000ths, so fractional shares need no floats.
    pub shares_e4: i64,
    pub price_cents: i64,
    pub account: String,
}

#[derive(Deserialize, Clone, Debug)]
pub struct NewTrade {
    pub at: String,
    pub kind: TradeKind,
    pub ticker: String,
    pub shares_e4: i64,
    pub price_cents: i64,
    pub account: String,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Price {
    pub ticker: String,
    pub cents: i64,
    /// The previous trading day's close, for "today's change"; `None` if Yahoo did not send it.
    pub prev_cents: Option<i64>,
    /// `YYYY-MM-DD HH:MM:SS`, local time.
    pub fetched_at: String,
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

const SCHEMA_V2: &str = "
CREATE TABLE trades(id INTEGER PRIMARY KEY, at TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('buy', 'sell')),
  ticker TEXT NOT NULL, shares_e4 INTEGER NOT NULL, price_cents INTEGER NOT NULL, account TEXT NOT NULL DEFAULT '');
CREATE TABLE prices(ticker TEXT PRIMARY KEY, cents INTEGER NOT NULL, fetched_at TEXT NOT NULL);
PRAGMA user_version = 2;
";

const SCHEMA_V3: &str = "
ALTER TABLE prices ADD COLUMN prev_cents INTEGER;
PRAGMA user_version = 3;
";

const SCHEMA_V4: &str = "
ALTER TABLE entries ADD COLUMN owed_by TEXT NOT NULL DEFAULT '';
PRAGMA user_version = 4;
";

/// 10,000,000 shares, in 1/10,000ths.
pub const MAX_SHARES_E4: i64 = 100_000_000_000;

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
    if e.owed_by.chars().count() > 100 {
        return Err("name of who owes too long".into());
    }
    Ok(day)
}

pub fn check_trade(t: &NewTrade, now: NaiveDateTime) -> R<()> {
    let at = NaiveDateTime::parse_from_str(&t.at, "%Y-%m-%d %H:%M")
        .map_err(|_| format!("not a YYYY-MM-DD HH:MM time: {:?}", t.at))?;
    if t.at.len() != 16 {
        return Err(format!("not a YYYY-MM-DD HH:MM time: {:?}", t.at));
    }
    if at > now {
        return Err(format!("{} is in the future", t.at));
    }
    if !crate::markets::prices::valid_ticker(&t.ticker) {
        return Err(format!("not a ticker: {:?}", t.ticker));
    }
    if t.shares_e4 <= 0 || t.shares_e4 > MAX_SHARES_E4 {
        return Err(format!("share count out of range for {}", t.ticker));
    }
    if t.price_cents <= 0 || t.price_cents > MAX_CENTS {
        return Err(format!("price out of range for {}", t.ticker));
    }
    if t.account.chars().count() > 100 {
        return Err("account name too long".into());
    }
    Ok(())
}

/// Shares held may never go below 0 at any point in time order.
fn check_position(conn: &rusqlite::Connection, ticker: &str) -> R<()> {
    let mut st = conn
        .prepare("SELECT at, kind, shares_e4 FROM trades WHERE ticker = ?1 ORDER BY at, id")
        .map_err(err)?;
    let rows = st
        .query_map([ticker], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, i64>(2)?,
            ))
        })
        .map_err(err)?;
    let mut held = 0i64;
    for row in rows {
        let (at, kind, n) = row.map_err(err)?;
        held += if kind == "buy" { n } else { -n };
        if held < 0 {
            return Err(format!("this sells more {ticker} than you hold on {at}"));
        }
    }
    Ok(())
}

impl MoneyDb {
    pub fn open(path: &Path) -> R<MoneyDb> {
        let conn = rusqlite::Connection::open(path).map_err(err)?;
        let version: i64 = conn
            .query_row("PRAGMA user_version", [], |r| r.get(0))
            .map_err(err)?;
        if version < 1 {
            conn.execute_batch(SCHEMA).map_err(err)?;
        }
        if version < 2 {
            conn.execute_batch(SCHEMA_V2).map_err(err)?;
        }
        if version < 3 {
            conn.execute_batch(SCHEMA_V3).map_err(err)?;
        }
        if version < 4 {
            conn.execute_batch(SCHEMA_V4).map_err(err)?;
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
                "INSERT INTO entries(day, time, item, cents, account, owed_by) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
                rusqlite::params![e.day, time, e.item.trim(), e.cents, e.account.trim(), e.owed_by.trim()],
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
                "SELECT id, day, time, item, cents, account, owed_by FROM entries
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
                owed_by: r.get(6)?,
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

impl MoneyDb {
    /// All trades or none; refused if any sell would take a position below 0.
    pub fn add_trades(&mut self, rows: &[NewTrade], now: NaiveDateTime) -> R<()> {
        for t in rows {
            check_trade(t, now)?;
        }
        let tx = self.conn.transaction().map_err(err)?;
        for t in rows {
            tx.execute(
                "INSERT INTO trades(at, kind, ticker, shares_e4, price_cents, account) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
                rusqlite::params![
                    t.at,
                    if t.kind == TradeKind::Buy { "buy" } else { "sell" },
                    t.ticker,
                    t.shares_e4,
                    t.price_cents,
                    t.account.trim()
                ],
            )
            .map_err(err)?;
        }
        for t in rows {
            check_position(&tx, &t.ticker)?;
        }
        tx.commit().map_err(err)
    }

    /// Refused if removing a buy would leave a later sell with nothing to sell.
    pub fn delete_trade(&mut self, id: i64) -> R<()> {
        let tx = self.conn.transaction().map_err(err)?;
        let ticker: Option<String> = tx
            .query_row("SELECT ticker FROM trades WHERE id = ?1", [id], |r| {
                r.get(0)
            })
            .ok();
        tx.execute("DELETE FROM trades WHERE id = ?1", [id])
            .map_err(err)?;
        if let Some(t) = ticker {
            check_position(&tx, &t)?;
        }
        tx.commit().map_err(err)
    }

    pub fn trades(&self) -> R<Vec<Trade>> {
        let mut st = self
            .conn
            .prepare("SELECT id, at, kind, ticker, shares_e4, price_cents, account FROM trades ORDER BY at DESC, id DESC")
            .map_err(err)?;
        st.query_map([], |r| {
            Ok(Trade {
                id: r.get(0)?,
                at: r.get(1)?,
                kind: if r.get::<_, String>(2)? == "buy" {
                    TradeKind::Buy
                } else {
                    TradeKind::Sell
                },
                ticker: r.get(3)?,
                shares_e4: r.get(4)?,
                price_cents: r.get(5)?,
                account: r.get(6)?,
            })
        })
        .map_err(err)?
        .collect::<Result<_, _>>()
        .map_err(err)
    }

    /// Tickers with shares held now.
    pub fn held_tickers(&self) -> R<Vec<String>> {
        let mut st = self
            .conn
            .prepare(
                "SELECT ticker FROM trades GROUP BY ticker
                 HAVING sum(CASE kind WHEN 'buy' THEN shares_e4 ELSE -shares_e4 END) > 0 ORDER BY ticker",
            )
            .map_err(err)?;
        st.query_map([], |r| r.get(0))
            .map_err(err)?
            .collect::<Result<_, _>>()
            .map_err(err)
    }

    pub fn prices(&self) -> R<Vec<Price>> {
        let mut st = self
            .conn
            .prepare("SELECT ticker, cents, prev_cents, fetched_at FROM prices ORDER BY ticker")
            .map_err(err)?;
        st.query_map([], |r| {
            Ok(Price {
                ticker: r.get(0)?,
                cents: r.get(1)?,
                prev_cents: r.get(2)?,
                fetched_at: r.get(3)?,
            })
        })
        .map_err(err)?
        .collect::<Result<_, _>>()
        .map_err(err)
    }

    pub fn set_price(&self, p: &Price) -> R<()> {
        self.conn
            .execute(
                "INSERT OR REPLACE INTO prices(ticker, cents, prev_cents, fetched_at) VALUES (?1, ?2, ?3, ?4)",
                rusqlite::params![p.ticker, p.cents, p.prev_cents, p.fetched_at],
            )
            .map(|_| ())
            .map_err(err)
    }

    /// Held tickers with no price, or a price fetched before `older_than`.
    pub fn stale_tickers(&self, older_than: NaiveDateTime) -> R<Vec<String>> {
        let cut = older_than.format("%Y-%m-%d %H:%M:%S").to_string();
        let prices = self.prices()?;
        Ok(self
            .held_tickers()?
            .into_iter()
            .filter(|t| !prices.iter().any(|p| &p.ticker == t && p.fetched_at >= cut))
            .collect())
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
            owed_by: String::new(),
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
    fn owed_by_round_trips_and_old_files_gain_it() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("money.sqlite");
        let c = rusqlite::Connection::open(&path).unwrap();
        for s in [SCHEMA, SCHEMA_V2, SCHEMA_V3] {
            c.execute_batch(s).unwrap();
        }
        c.execute(
            "INSERT INTO entries(day, time, item, cents) VALUES ('2026-11-01', '09:00', 'Old', 100)",
            [],
        )
        .unwrap();
        drop(c);
        let mut db = MoneyDb::open(&path).unwrap();
        db.add(
            &[NewEntry {
                owed_by: " Sam ".into(),
                ..row("2026-11-02", "Lunch", 2400, "")
            }],
            d(TODAY),
            "12:00",
        )
        .unwrap();
        let es = db.entries(d("2026-11-01"), d("2026-11-30")).unwrap();
        assert_eq!(
            es.iter().map(|e| e.owed_by.as_str()).collect::<Vec<_>>(),
            ["Sam", ""]
        );
        let long = NewEntry {
            owed_by: "x".repeat(101),
            ..row(TODAY, "Lunch", 100, "")
        };
        assert!(db.add(&[long], d(TODAY), "12:00").is_err());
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

    fn trade(at: &str, kind: TradeKind, ticker: &str, shares: i64, price: i64) -> NewTrade {
        NewTrade {
            at: at.into(),
            kind,
            ticker: ticker.into(),
            shares_e4: shares * 10_000,
            price_cents: price * 100,
            account: "Robinhood".into(),
        }
    }
    fn now() -> NaiveDateTime {
        NaiveDateTime::parse_from_str("2026-11-08 15:42", "%Y-%m-%d %H:%M").unwrap()
    }

    #[test]
    fn trades_round_trip_and_bad_ones_are_refused() {
        let (_t, mut db) = db();
        use TradeKind::*;
        db.add_trades(
            &[
                trade("2026-03-01 10:00", Buy, "AAPL", 10, 172),
                trade("2026-09-01 09:31", Sell, "AAPL", 4, 226),
            ],
            now(),
        )
        .unwrap();
        let ts = db.trades().unwrap();
        assert_eq!((ts[0].kind, ts[0].shares_e4), (Sell, 40_000));
        for bad in [
            trade("2026-11-08 15:43", Buy, "AAPL", 1, 1), // future
            trade("2026-11-08", Buy, "AAPL", 1, 1),       // no time
            trade("2026-11-01 10:00", Buy, "aapl", 1, 1), // not upper-case
            trade("2026-11-01 10:00", Buy, "AAPL&x=1", 1, 1), // would leak into a URL
            trade("2026-11-01 10:00", Buy, "AAPL", 0, 1),
            trade("2026-11-01 10:00", Buy, "AAPL", 1, 0),
        ] {
            assert!(db.add_trades(&[bad], now()).is_err());
        }
        assert_eq!(db.trades().unwrap().len(), 2);
    }

    #[test]
    fn cannot_sell_more_than_held_now_or_by_deleting_a_buy() {
        let (_t, mut db) = db();
        use TradeKind::*;
        let e = db
            .add_trades(&[trade("2026-11-01 10:00", Sell, "TSLA", 1, 250)], now())
            .unwrap_err();
        assert!(e.contains("more TSLA than you hold"), "{e}");
        db.add_trades(&[trade("2026-02-01 10:00", Buy, "TSLA", 2, 280)], now())
            .unwrap();
        // Selling before the buy happened is also too many.
        assert!(
            db.add_trades(&[trade("2026-01-01 10:00", Sell, "TSLA", 1, 250)], now())
                .is_err()
        );
        db.add_trades(&[trade("2026-03-01 10:00", Sell, "TSLA", 2, 300)], now())
            .unwrap();
        assert!(db.held_tickers().unwrap().is_empty());
        let buy = db
            .trades()
            .unwrap()
            .into_iter()
            .find(|t| t.kind == Buy)
            .unwrap();
        assert!(db.delete_trade(buy.id).is_err());
        assert_eq!(db.trades().unwrap().len(), 2);
    }

    #[test]
    fn stale_prices_are_held_tickers_missing_or_old() {
        let (_t, mut db) = db();
        use TradeKind::*;
        db.add_trades(
            &[
                trade("2026-01-01 10:00", Buy, "AAPL", 1, 100),
                trade("2026-01-01 10:00", Buy, "VOO", 1, 400),
            ],
            now(),
        )
        .unwrap();
        db.set_price(&Price {
            ticker: "AAPL".into(),
            cents: 22987,
            prev_cents: None,
            fetched_at: "2026-11-08 15:40:00".into(),
        })
        .unwrap();
        db.set_price(&Price {
            ticker: "VOO".into(),
            cents: 54000,
            prev_cents: Some(53500),
            fetched_at: "2026-11-08 15:00:00".into(),
        })
        .unwrap();
        let cut = NaiveDateTime::parse_from_str("2026-11-08 15:27", "%Y-%m-%d %H:%M").unwrap();
        assert_eq!(db.stale_tickers(cut).unwrap(), vec!["VOO"]);
    }

    #[test]
    fn version_1_file_gets_the_trade_tables() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("money.sqlite");
        rusqlite::Connection::open(&path)
            .unwrap()
            .execute_batch(SCHEMA)
            .unwrap();
        let db = MoneyDb::open(&path).unwrap();
        assert!(db.trades().unwrap().is_empty());
    }

    #[test]
    fn version_2_file_keeps_prices_and_gains_prev_close() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("money.sqlite");
        let c = rusqlite::Connection::open(&path).unwrap();
        c.execute_batch(SCHEMA).unwrap();
        c.execute_batch(SCHEMA_V2).unwrap();
        c.execute(
            "INSERT INTO prices(ticker, cents, fetched_at) VALUES ('VOO', 54000, '2026-11-08 15:00:00')",
            [],
        )
        .unwrap();
        drop(c);
        let db = MoneyDb::open(&path).unwrap();
        let p = &db.prices().unwrap()[0];
        assert_eq!(
            (p.ticker.as_str(), p.cents, p.prev_cents),
            ("VOO", 54000, None)
        );
        let v: i64 = db
            .conn
            .query_row("PRAGMA user_version", [], |r| r.get(0))
            .unwrap();
        assert_eq!(v, 4);
        db.set_price(&Price {
            prev_cents: Some(53000),
            ..p.clone()
        })
        .unwrap();
        assert_eq!(db.prices().unwrap()[0].prev_cents, Some(53000));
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
