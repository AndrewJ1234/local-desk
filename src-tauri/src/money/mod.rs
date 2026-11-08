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
