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

/// Sets the off list, then builds the lists on a background thread and hands them to WebKit
/// on the main thread. Tabs get each list as soon as it is ready. Deviation from the plan
/// (compile from setup on the main thread): converting takes about 5.8 s in a debug build,
/// which would delay every start; all WebKit calls still run on the main thread.
pub fn start(app: &AppHandle, off: Vec<String>) {
    *off_hosts() = off.into_iter().collect();
    #[cfg(target_os = "macos")]
    {
        let app = app.clone();
        std::thread::spawn(move || {
            let lists: Vec<_> = convert::bundled()
                .into_iter()
                .enumerate()
                .map(|(n, (_, json))| (convert::list_id(n, &json), json))
                .collect();
            let main = app.clone();
            if let Err(e) = app.run_on_main_thread(move || webkit::start(main, lists)) {
                eprintln!("ad blocker: could not start: {e}");
            }
        });
    }
    #[cfg(not(target_os = "macos"))]
    let _ = app;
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
    fn host_is_lowercase_and_empty_without_one() {
        assert_eq!(
            host_of(&"https://WWW.Example.com/a".parse().unwrap()),
            "www.example.com"
        );
        assert_eq!(host_of(&"about:blank".parse().unwrap()), "");
    }
}
