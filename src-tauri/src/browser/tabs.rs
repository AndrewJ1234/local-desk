//! Tab and space commands (privacy-critical: the only caller of `BrowserDb`). No network.
use super::db::{BrowserData, BrowserDb, SaveTo};
use super::{is_private, label, to_url};
use std::sync::Mutex;
use tauri::{AppHandle, Manager, State};

/// The open browser database, or why it did not open.
pub struct BrowserState {
    pub db: Mutex<Result<BrowserDb, String>>,
}

fn with_db<T>(
    st: &State<BrowserState>,
    f: impl FnOnce(&BrowserDb) -> Result<T, String>,
) -> Result<T, String> {
    let guard = st.db.lock().map_err(|e| e.to_string())?;
    match &*guard {
        Ok(db) => f(db),
        Err(e) => Err(format!("Browser tabs are unavailable: {e}")),
    }
}

fn now_ms() -> i64 {
    chrono::Local::now().timestamp_millis()
}

/// Closes the page of tab `id`; a tab that has no webview is fine.
pub fn close_webview(app: &AppHandle, id: u32) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    super::nav_fail::forget(id);
    match app.get_webview(&label(id)) {
        Some(w) => w.close().map_err(|e| e.to_string()),
        None => Ok(()),
    }
}

#[tauri::command]
pub fn browser_data(st: State<BrowserState>) -> Result<BrowserData, String> {
    with_db(&st, |db| db.data())
}

#[tauri::command]
pub fn browser_space_add(
    st: State<BrowserState>,
    name: String,
    color: String,
) -> Result<BrowserData, String> {
    with_db(&st, |db| {
        db.add_space(&name, &color, now_ms())?;
        db.data()
    })
}

#[tauri::command]
pub fn browser_space_rename(
    st: State<BrowserState>,
    id: u32,
    name: String,
) -> Result<BrowserData, String> {
    with_db(&st, |db| {
        db.rename_space(id, &name)?;
        db.data()
    })
}

#[tauri::command]
pub fn browser_space_delete(
    app: AppHandle,
    st: State<BrowserState>,
    id: u32,
) -> Result<BrowserData, String> {
    // Close pages after the db lock is released: page callbacks lock it on the main thread.
    let (ids, data) = with_db(&st, |db| Ok((db.delete_space(id)?, db.data()?)))?;
    for tab in ids {
        let _ = close_webview(&app, tab);
    }
    Ok(data)
}

#[tauri::command]
pub fn browser_tab_add(
    st: State<BrowserState>,
    space: u32,
    at: usize,
    url: String,
) -> Result<BrowserData, String> {
    let url = to_url(&url).map(String::from).unwrap_or_default();
    with_db(&st, |db| {
        db.add_tab(space, at, &url, now_ms())?;
        db.data()
    })
}

#[tauri::command]
pub fn browser_tab_delete(
    app: AppHandle,
    st: State<BrowserState>,
    id: u32,
) -> Result<BrowserData, String> {
    close_webview(&app, id)?;
    with_db(&st, |db| {
        db.delete_tab(id, now_ms())?;
        db.data()
    })
}

#[tauri::command]
pub fn browser_tab_seen(st: State<BrowserState>, id: u32) -> Result<BrowserData, String> {
    with_db(&st, |db| {
        db.set_seen(id, now_ms())?;
        db.data()
    })
}

#[tauri::command]
pub fn browser_tab_keep(
    st: State<BrowserState>,
    id: u32,
    keep: bool,
) -> Result<BrowserData, String> {
    with_db(&st, |db| {
        db.set_keep(id, keep)?;
        db.data()
    })
}

/// Switches the ad blocker off or on for one site, then tells the blocker.
#[tauri::command]
pub fn browser_adblock_site(
    app: AppHandle,
    st: State<BrowserState>,
    host: String,
    off: bool,
) -> Result<BrowserData, String> {
    let data = with_db(&st, |db| {
        db.set_adblock_off(&host, off)?;
        db.data()
    })?;
    // After the db lock is released: the blocker may touch pages, whose callbacks lock it.
    super::adblock::set_off_hosts(&app, data.adblock_off.clone());
    Ok(data)
}

/// Saves a tab's page to a folder (`folder`) or to a new one (`new_folder`), with a thought, and closes the tab's page.
#[tauri::command]
pub fn browser_save(
    app: AppHandle,
    st: State<BrowserState>,
    tab: u32,
    folder: Option<u32>,
    new_folder: Option<String>,
    thought: String,
) -> Result<BrowserData, String> {
    let to = match (folder, new_folder) {
        (Some(id), None) => SaveTo::Folder(id),
        (None, Some(name)) => SaveTo::New(name),
        _ => return Err("Choose a folder.".into()),
    };
    // Close the page after the db lock is released: page callbacks lock it on the main thread.
    let data = with_db(&st, |db| {
        db.save_tab(tab, to, &thought, now_ms())?;
        db.data()
    })?;
    let _ = close_webview(&app, tab);
    Ok(data)
}

#[tauri::command]
pub fn browser_page_delete(st: State<BrowserState>, id: u32) -> Result<BrowserData, String> {
    with_db(&st, |db| {
        db.delete_page(id)?;
        db.data()
    })
}

#[tauri::command]
pub fn browser_folder_rename(
    st: State<BrowserState>,
    id: u32,
    name: String,
) -> Result<BrowserData, String> {
    with_db(&st, |db| {
        db.rename_folder(id, &name)?;
        db.data()
    })
}

#[tauri::command]
pub fn browser_folder_delete(st: State<BrowserState>, id: u32) -> Result<BrowserData, String> {
    with_db(&st, |db| {
        db.delete_folder(id)?;
        db.data()
    })
}

/// Only web addresses are kept as a tab's address: about:blank, data: and blob: pages would wake as blanks.
fn storable(url: &str) -> bool {
    url.starts_with("http://") || url.starts_with("https://")
}

/// Whether a tab's address may be stored: never for a private tab.
fn should_store(id: u32, url: &str) -> bool {
    !is_private(id) && storable(url)
}

/// (store the address, store the title). A private tab stores neither.
fn store_decision(id: u32, url: &str) -> (bool, bool) {
    (should_store(id, url), !is_private(id))
}

/// Saves a page's address (web addresses only) and title for its tab. Errors are ignored: the page must keep working.
pub fn save_page(app: &AppHandle, id: u32, url: &str, title: Option<&str>) {
    let (store_url, store_title) = store_decision(id, url);
    if !store_title {
        return;
    }
    let st = app.state::<BrowserState>();
    if let Ok(guard) = st.db.lock()
        && let Ok(db) = &*guard
    {
        let _ = db.set_page(id, store_url.then_some(url), title);
    }
}

/// Empties a tab's stored address and title (Back past its first page). Private tabs store nothing.
pub fn clear_page(app: &AppHandle, id: u32) {
    if is_private(id) {
        return;
    }
    let st = app.state::<BrowserState>();
    if let Ok(guard) = st.db.lock()
        && let Ok(db) = &*guard
    {
        let _ = db.set_page(id, Some(""), Some(""));
    }
}

#[cfg(test)]
mod tests {
    use super::{should_store, storable, store_decision};
    use crate::browser::PRIVATE_BASE;

    #[test]
    fn private_tabs_are_never_stored() {
        assert!(!should_store(PRIVATE_BASE, "https://a.com"));
        assert!(!should_store(PRIVATE_BASE + 5, "https://a.com"));
        assert!(should_store(7, "https://a.com"));
        assert_eq!(
            store_decision(PRIVATE_BASE + 1, "https://a.com"),
            (false, false)
        );
        assert_eq!(store_decision(7, "https://a.com"), (true, true));
        assert_eq!(store_decision(7, "about:blank"), (false, true));
    }

    #[test]
    fn only_web_addresses_are_stored() {
        assert!(storable("https://a.com/x"));
        assert!(storable("http://a.com"));
        for u in [
            "about:blank",
            "data:text/html,hi",
            "blob:https://a.com/1",
            "",
        ] {
            assert!(!storable(u), "{u}");
        }
    }
}
