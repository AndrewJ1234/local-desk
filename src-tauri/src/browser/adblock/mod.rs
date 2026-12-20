//! Ad blocker: bundled lists converted to WebKit content-blocker rules. No network, ever.
//! On other platforms than macOS the blocker does nothing.
pub mod convert;
#[cfg(target_os = "macos")]
mod webkit;

use std::collections::BTreeSet;
use std::sync::{Mutex, MutexGuard};
use tauri::{AppHandle, Manager, Url, Webview};

/// Hosts (lowercase) where the owner switched the blocker off. Any thread.
static OFF: Mutex<BTreeSet<String>> = Mutex::new(BTreeSet::new());

fn off_hosts() -> MutexGuard<'static, BTreeSet<String>> {
    OFF.lock().unwrap_or_else(|e| e.into_inner())
}

/// How many of the ready lists a page on `host` gets: all, or none when switched off.
fn lists_to_attach(ready: usize, host: &str, off: &BTreeSet<String>) -> usize {
    if off.contains(&host.to_lowercase()) {
        0
    } else {
        ready
    }
}

/// The host the blocker decides by: lowercase, empty for `about:` and the like.
pub fn host_of(url: &Url) -> String {
    url.host_str().unwrap_or_default().to_lowercase()
}

/// `adblock-<hash>-<n>of<k>`: list `n` of `k`, for the lists and converter with this hash.
fn list_id(hash: &str, n: usize, k: usize) -> String {
    format!("adblock-{hash}-{n}of{k}")
}

/// What to do with the ids WebKit has stored.
#[derive(Debug, PartialEq)]
struct Plan {
    /// Every current list, when all `k` of them are stored: look up, no converting.
    complete: Option<Vec<String>>,
    /// Our lists from another hash (older lists or converter): remove.
    stale: Vec<String>,
}

fn plan(available: &[String], hash: &str) -> Plan {
    let current = format!("adblock-{hash}-");
    let stale = available
        .iter()
        .filter(|id| id.starts_with("adblock-") && !id.starts_with(&current))
        .cloned()
        .collect();
    let total = available.iter().find_map(|id| {
        let (_, k) = id.strip_prefix(&current)?.split_once("of")?;
        k.parse::<usize>().ok()
    });
    let complete = total
        .map(|k| (0..k).map(|n| list_id(hash, n, k)).collect::<Vec<_>>())
        .filter(|ids| ids.iter().all(|id| available.contains(id)));
    Plan { complete, stale }
}

/// Sets the off list, then WebKit loads the lists on the main thread. Converting (about 5.8 s
/// in a debug build) runs only when WebKit lacks a current list, and then on a background
/// thread. Deviation from the plan (compile from setup on the main thread): converting there
/// would delay the start; all WebKit calls still run on the main thread.
/// Tabs get each list as soon as it is ready.
pub fn start(app: &AppHandle, off: Vec<String>) {
    *off_hosts() = off.into_iter().collect();
    #[cfg(target_os = "macos")]
    {
        let app = app.clone();
        on_main(app.clone(), |app| {
            webkit::compile_safety(app, super::https::rules(), Box::new(|_| {}))
        });
        std::thread::spawn(move || {
            let hash = convert::bundle_hash();
            on_main(app, move |app| webkit::start(app, hash));
        });
    }
    #[cfg(not(target_os = "macos"))]
    let _ = app;
}

/// Converts the lists off the main thread, then lets WebKit look up or compile each one.
#[cfg(target_os = "macos")]
fn convert_and_compile(app: AppHandle, hash: String) {
    std::thread::spawn(move || {
        let lists = convert::bundled();
        let k = lists.len();
        let lists: Vec<_> = lists
            .into_iter()
            .enumerate()
            .map(|(n, (_, json))| (list_id(&hash, n, k), Some(json)))
            .collect();
        on_main(app, move |app| webkit::open(app, lists));
    });
}

#[cfg(target_os = "macos")]
fn on_main(app: AppHandle, f: impl FnOnce(AppHandle) + Send + 'static) {
    let a = app.clone();
    if let Err(e) = app.run_on_main_thread(move || f(a)) {
        eprintln!("ad blocker: could not reach the main thread: {e}");
    }
}

/// Rebuilds the safety list (an http host was allowed), then runs `then` on the main thread
/// once every tab has it. No-op off macOS, where `then` runs at once.
pub fn refresh_safety(app: &AppHandle, then: impl FnOnce(&AppHandle) + Send + 'static) {
    #[cfg(target_os = "macos")]
    on_main(app.clone(), move |app| {
        webkit::compile_safety(app, super::https::rules(), Box::new(then))
    });
    #[cfg(not(target_os = "macos"))]
    then(app);
}

/// Gives the tab the lists for `host` (none when the blocker is off there).
pub fn attach_for(webview: &Webview, host: &str) {
    #[cfg(target_os = "macos")]
    webkit::attach(webview, host.to_string());
    #[cfg(not(target_os = "macos"))]
    let _ = (webview, host);
}

/// Every open browser tab gets the lists for the page it shows now.
fn reattach_all(app: &AppHandle) {
    for (label, w) in app.webviews() {
        if label.starts_with("browser-") {
            let host = w.url().map(|u| host_of(&u)).unwrap_or_default();
            attach_for(&w, &host);
        }
    }
}

/// Tells the blocker which hosts have it switched off; open tabs follow at once (the UI
/// reloads the page so the change shows).
pub fn set_off_hosts(app: &AppHandle, hosts: Vec<String>) {
    *off_hosts() = hosts.into_iter().collect();
    reattach_all(app);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn off_host_gets_no_lists_others_get_all() {
        let off: BTreeSet<String> = ["news.example".to_string()].into();
        assert_eq!(lists_to_attach(4, "news.example", &off), 0);
        assert_eq!(lists_to_attach(4, "NEWS.Example", &off), 0);
        assert_eq!(lists_to_attach(4, "www.news.example", &off), 4);
        assert_eq!(lists_to_attach(4, "other.example", &off), 4);
        assert_eq!(lists_to_attach(0, "other.example", &off), 0);
        assert_eq!(lists_to_attach(3, "", &off), 3);
    }

    #[test]
    fn list_ids_carry_hash_index_and_total() {
        assert_eq!(list_id("00ff", 2, 4), "adblock-00ff-2of4");
    }

    #[test]
    fn complete_current_set_is_reused_and_old_ids_are_stale() {
        let ids = |v: &[&str]| v.iter().map(|s| s.to_string()).collect::<Vec<_>>();
        let all = ids(&[
            "adblock-h-0of2",
            "adblock-h-1of2",
            "adblock-old-0of1",
            "other",
        ]);
        let p = plan(&all, "h");
        assert_eq!(p.complete, Some(ids(&["adblock-h-0of2", "adblock-h-1of2"])));
        assert_eq!(p.stale, ids(&["adblock-old-0of1"]));
        // A missing list means converting again; nothing current is stale.
        let p = plan(&ids(&["adblock-h-1of2"]), "h");
        assert_eq!(p.complete, None);
        assert!(p.stale.is_empty());
        // First run, and lists from before this id format.
        assert_eq!(plan(&[], "h").complete, None);
        let p = plan(&ids(&["adblock-0-cbf29ce484222325"]), "h");
        assert_eq!(
            (p.complete, p.stale),
            (None, ids(&["adblock-0-cbf29ce484222325"]))
        );
        // Not a hash prefix match: "adblock-hh-" is not "adblock-h-".
        assert_eq!(
            plan(&ids(&["adblock-hh-0of1"]), "h").stale,
            ids(&["adblock-hh-0of1"])
        );
    }

    #[test]
    fn host_is_lowercase_and_empty_without_one() {
        assert_eq!(
            host_of(&"https://WWW.Example.com/a".parse().unwrap()),
            "www.example.com"
        );
        assert_eq!(host_of(&"about:blank".parse().unwrap()), "");
    }
}
