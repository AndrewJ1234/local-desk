//! Spending (step 5, part 1): purchases the owner says or types. Local only; no network.
pub mod db;

use crate::habits::parse_day;
use chrono::Local;
use db::{Entry, MoneyDb, NewEntry};
use std::sync::Mutex;
use tauri::State;

/// The open money database, or why it did not open (Finance shows the error).
pub struct MoneyState {
    pub db: Mutex<Result<MoneyDb, String>>,
}

fn with_db<T>(
    st: &State<MoneyState>,
    f: impl FnOnce(&mut MoneyDb) -> Result<T, String>,
) -> Result<T, String> {
    let mut guard = st.db.lock().map_err(|e| e.to_string())?;
    match &mut *guard {
        Ok(db) => f(db),
        Err(e) => Err(format!("Finance is unavailable: {e}")),
    }
}

#[derive(serde::Serialize)]
pub struct MoneyData {
    entries: Vec<Entry>,
    accounts: Vec<String>,
    budget_cents: Option<i64>,
}

#[tauri::command]
pub fn money_data(st: State<MoneyState>, from: String, to: String) -> Result<MoneyData, String> {
    let (from, to) = (parse_day(&from)?, parse_day(&to)?);
    with_db(&st, |db| {
        Ok(MoneyData {
            entries: db.entries(from, to)?,
            accounts: db.accounts()?,
            budget_cents: db.budget()?,
        })
    })
}

#[tauri::command]
pub fn money_add(st: State<MoneyState>, entries: Vec<NewEntry>) -> Result<(), String> {
    let now = Local::now();
    with_db(&st, |db| {
        db.add(&entries, now.date_naive(), &now.format("%H:%M").to_string())
    })
}

#[tauri::command]
pub fn money_delete(st: State<MoneyState>, id: i64) -> Result<(), String> {
    with_db(&st, |db| db.delete(id))
}

#[tauri::command]
pub fn money_accounts_set(st: State<MoneyState>, names: Vec<String>) -> Result<(), String> {
    with_db(&st, |db| db.set_accounts(&names))
}

#[tauri::command]
pub fn money_budget_set(st: State<MoneyState>, cents: Option<i64>) -> Result<(), String> {
    with_db(&st, |db| db.set_budget(cents))
}

// ---- Investing (part 2) ------------------------------------------------------------------

use crate::markets::prices;
use chrono::Duration;
use db::{NewTrade, Price, Trade};

/// Prices younger than this are not fetched again.
const PRICE_MAX_AGE_MIN: i64 = 15;

#[derive(serde::Serialize)]
pub struct InvestData {
    trades: Vec<Trade>,
    prices: Vec<Price>,
}

#[tauri::command]
pub fn invest_data(st: State<MoneyState>) -> Result<InvestData, String> {
    with_db(&st, |db| {
        Ok(InvestData {
            trades: db.trades()?,
            prices: db.prices()?,
        })
    })
}

#[tauri::command]
pub fn invest_add(st: State<MoneyState>, trades: Vec<NewTrade>) -> Result<(), String> {
    with_db(&st, |db| db.add_trades(&trades, Local::now().naive_local()))
}

#[tauri::command]
pub fn invest_delete(st: State<MoneyState>, id: i64) -> Result<(), String> {
    with_db(&st, |db| db.delete_trade(id))
}

/// Fetches prices for held tickers older than 15 minutes; the database lock is not held while
/// waiting on the network. A failed ticker keeps its old price. Returns all prices.
#[tauri::command(async)]
pub fn invest_refresh(st: State<'_, MoneyState>) -> Result<Vec<Price>, String> {
    let now = Local::now().naive_local();
    let stale = with_db(&st, |db| {
        db.stale_tickers(now - Duration::minutes(PRICE_MAX_AGE_MIN))
    })?;
    let mut failed = vec![];
    for t in stale {
        match prices::fetch(&t) {
            Ok((cents, prev_cents)) => with_db(&st, |db| {
                db.set_price(&Price {
                    ticker: t.clone(),
                    cents,
                    prev_cents,
                    fetched_at: Local::now().format("%Y-%m-%d %H:%M:%S").to_string(),
                })
            })?,
            Err(e) => failed.push(e),
        }
    }
    if !failed.is_empty() {
        eprintln!("price refresh: {}", failed.join("; "));
    }
    with_db(&st, |db| db.prices())
}
