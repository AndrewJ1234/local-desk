//! Browser workspace (privacy-critical): child webviews `browser-<id>` in the main window.
//! Pages get no IPC grants (capabilities/main.json targets the `main` webview only), no app
//! scripts other than the fixed history calls, and no app events.
pub mod adblock;
pub mod db;
pub mod https;
#[cfg(target_os = "macos")]
mod nav_fail;
pub mod safety;
pub mod tabs;

use serde::{Deserialize, Serialize};
use std::sync::Arc;
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::webview::{NewWindowResponse, PageLoadEvent, PermissionResponse};
use tauri::{
    AppHandle, Emitter, EventTarget, LogicalPosition, LogicalSize, Manager, Url, Webview,
    WebviewBuilder, WebviewUrl,
};

/// The page area in CSS pixels of the main webview (= logical pixels of the window).
#[derive(Deserialize)]
pub struct Rect {
    x: f64,
    y: f64,
    w: f64,
    h: f64,
}

#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Nav {
    Back,
    Forward,
    Reload,
}

/// `browser://page`: sent to the main webview when a load finishes (`title: None`) and when
/// the title changes.
#[derive(Serialize, Clone)]
struct Page {
    id: u32,
    url: String,
    title: Option<String>,
}

/// `browser://blocked`: a tab tried to open a known malware or scam site; it was refused.
#[derive(Serialize, Clone)]
struct Blocked {
    id: u32,
    url: String,
    threat: safety::Threat,
    /// Nothing has loaded in the tab yet, so this was the main page.
    first: bool,
}

fn send_page(app: &AppHandle, id: u32, url: String, title: Option<String>) {
    let _ = app.emit_to(
        EventTarget::webview("main"),
        "browser://page",
        Page { id, url, title },
    );
}

fn tab(app: &AppHandle, id: u32) -> Result<Webview, String> {
    app.get_webview(&label(id))
        .ok_or_else(|| format!("no browser tab {id}"))
}

/// The address to load, without tracking parameters.
fn search_or_url(input: &str) -> Result<Url, String> {
    let url = to_url(input).ok_or_else(|| "empty address".to_string())?;
    Ok(https::clean_url(&url).unwrap_or(url))
}

/// Private tabs have ids from here up (same value in the UI). They open incognito and are never stored.
pub const PRIVATE_BASE: u32 = 2_000_000_000;

/// The tab the UI says is visible while the Browser workspace is up (for screen time). The one
/// writer is `browser_visible`; `browser_close` only clears it. Never held across webview calls.
static VISIBLE: Mutex<Option<u32>> = Mutex::new(None);

/// The UI reports the visible tab (stored or private, even a blank one with no webview yet), or `None`.
#[tauri::command]
pub fn browser_visible(id: Option<u32>) {
    if let Ok(mut g) = VISIBLE.lock() {
        *g = id;
    }
}

/// The visible tab's id and URL (`None` when it has no webview yet).
/// A private id may be reused after its tab closes; harmless, a reused private id is still private.
pub fn visible_tab(app: &AppHandle) -> Option<(u32, Option<String>)> {
    let id = (*VISIBLE.lock().ok()?)?; // copy out; lock released before the webview call
    let url = app
        .get_webview(&label(id))
        .and_then(|w| w.url().ok())
        .map(|u| u.to_string());
    Some((id, url))
}

pub fn is_private(id: u32) -> bool {
    id >= PRIVATE_BASE
}

#[tauri::command]
pub fn browser_open(app: AppHandle, id: u32, input: String, rect: Rect) -> Result<(), String> {
    if app.get_webview(&label(id)).is_some() {
        return Err(format!("browser tab {id} is already open"));
    }
    let url = search_or_url(&input)?;
    let window = app.get_window("main").ok_or("no main window")?;
    let (load_app, title_app, popup_app) = (app.clone(), app.clone(), app.clone());
    let nav_app = app.clone();
    // Whether a page has started in this webview (main frame, at commit): until then a
    // refused load is the tab's first page (an iframe needs a page around it).
    let loaded = Arc::new(AtomicBool::new(false));
    let loaded_nav = loaded.clone();
    // Opens at about:blank so the ad-block lists are on before the first real load.
    let blank = Url::parse("about:blank").map_err(|e| e.to_string())?;
    #[cfg(target_os = "macos")]
    if let Some(main) = app.get_webview("main") {
        nav_fail::install(&main);
    }
    let builder = WebviewBuilder::new(label(id), WebviewUrl::External(blank))
        .incognito(is_private(id))
        .initialization_script(https::link_script())
        // Sites get no camera, microphone or other permission, and no macOS prompt asks.
        .on_permission_request(|_, _| PermissionResponse::Deny)
        // Every frame's navigations: a known bad site is refused and the UI shows the block
        // page. wry does not say which frame, so after the first load the refused one may be
        // an iframe: `first` tells the UI which case it is in.
        .on_navigation(move |url| {
            if !allowed_nav(url) {
                return false;
            }
            let Some(threat) = safety::threat(&adblock::host_of(url)) else {
                return true;
            };
            let _ = nav_app.emit_to(
                EventTarget::webview("main"),
                "browser://blocked",
                Blocked {
                    id,
                    url: url.to_string(),
                    threat,
                    first: !loaded_nav.load(Ordering::Relaxed),
                },
            );
            false
        })
        .on_download(|_, _| false)
        // Links that ask for a new window open in the same tab.
        .on_new_window(move |url, _| {
            if allowed_nav(&url) {
                let app = popup_app.clone();
                tauri::async_runtime::spawn(async move {
                    if let Ok(w) = tab(&app, id) {
                        let _ = w.navigate(url);
                    }
                });
            }
            NewWindowResponse::Deny
        })
        .on_page_load(move |w, load| {
            // Lists follow the page's host here (main frame, at commit) and not in
            // `on_navigation`: wry calls that for every frame, and an iframe of another host
            // must not switch the page's lists.
            // No host (the about:blank start page): keep the lists `browser_open` set for
            // the real address.
            let host = adblock::host_of(load.url());
            if load.event() == PageLoadEvent::Started && !host.is_empty() {
                loaded.store(true, Ordering::Relaxed);
                adblock::attach_for(&w, &host);
            }
            if load.event() != PageLoadEvent::Finished {
                return;
            }
            // The about:blank start page is not a page of the tab: no store, no page event.
            if load.url().as_str() != "about:blank" {
                let url = load.url().to_string();
                tabs::save_page(&load_app, id, &url, None);
                send_page(&load_app, id, url, None);
            } else if back_to_start(&w) {
                // Back (button or swipe) past the first page: the tab is empty again and the
                // UI shows the new tab page. Not on the first open, nor on a page's own
                // about:blank (that adds a history entry, so there is something behind it).
                tabs::clear_page(&load_app, id);
                let _ = load_app.emit_to(EventTarget::webview("main"), "browser://start", id);
            }
        })
        .on_document_title_changed(move |w, title| {
            let url = w.url().map(|u| u.to_string()).unwrap_or_default();
            if url == "about:blank" {
                return;
            }
            tabs::save_page(&title_app, id, &url, Some(&title));
            send_page(&title_app, id, url, Some(title));
        });
    let webview = window
        .add_child(
            builder,
            LogicalPosition::new(rect.x, rect.y),
            LogicalSize::new(rect.w, rect.h),
        )
        .map_err(|e| e.to_string())?;
    allow_swipe_nav(&webview);
    #[cfg(target_os = "macos")]
    nav_fail::watch(&app, &webview, id);
    // Both calls go to the main thread in order, so the lists are attached before the load.
    adblock::attach_for(&webview, &adblock::host_of(&url));
    webview.navigate(url).map_err(|e| {
        // Close the half-open tab, so a retry does not get "already open".
        let _ = webview.close();
        e.to_string()
    })
}

/// Whether the tab is on the first entry of its history with pages ahead: the about:blank
/// start page, reached by going Back.
#[cfg(target_os = "macos")]
fn back_to_start(webview: &Webview) -> bool {
    let (tx, rx) = std::sync::mpsc::channel();
    let r = webview.with_webview(move |pw| {
        // SAFETY: on macOS `inner()` is this tab's WKWebView, alive while the webview lives;
        // we are on the main thread inside `with_webview`.
        let (back, fwd): (bool, bool) = unsafe {
            let wk = pw.inner() as *mut objc2::runtime::AnyObject;
            (
                objc2::msg_send![wk, canGoBack],
                objc2::msg_send![wk, canGoForward],
            )
        };
        let _ = tx.send(at_start(back, fwd));
    });
    // `on_page_load` runs on the main thread, so the closure above has already run.
    r.is_ok() && rx.try_recv().unwrap_or(false)
}

#[cfg(not(target_os = "macos"))]
fn back_to_start(_: &Webview) -> bool {
    false
}

fn at_start(can_go_back: bool, can_go_forward: bool) -> bool {
    !can_go_back && can_go_forward
}

/// Two-finger swipe goes back and forward, as in Safari (WKWebView has it off by default).
#[cfg(target_os = "macos")]
fn allow_swipe_nav(webview: &Webview) {
    let r = webview.with_webview(|pw| {
        // SAFETY: on macOS `inner()` is this tab's WKWebView, alive while the webview lives;
        // we are on the main thread inside `with_webview`.
        unsafe {
            let wk = pw.inner() as *mut objc2::runtime::AnyObject;
            let _: () = objc2::msg_send![wk, setAllowsBackForwardNavigationGestures: true];
        }
    });
    if let Err(e) = r {
        eprintln!("browser: could not turn on swipe navigation: {e}");
    }
}

#[cfg(not(target_os = "macos"))]
fn allow_swipe_nav(_: &Webview) {}

/// Put the tab over the page area, or hide it (`None`).
#[tauri::command]
pub fn browser_place(app: AppHandle, id: u32, rect: Option<Rect>) -> Result<(), String> {
    let w = tab(&app, id)?;
    let Some(r) = rect else {
        return w.hide().map_err(|e| e.to_string());
    };
    w.set_bounds(tauri::Rect {
        position: LogicalPosition::new(r.x, r.y).into(),
        size: LogicalSize::new(r.w, r.h).into(),
    })
    .and_then(|_| w.show())
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn browser_go(app: AppHandle, id: u32, input: String) -> Result<(), String> {
    let url = search_or_url(&input)?;
    let w = tab(&app, id)?;
    // Same queue as `navigate`, so the lists for the new host are on before the load.
    adblock::attach_for(&w, &adblock::host_of(&url));
    w.navigate(url).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn browser_nav(app: AppHandle, id: u32, action: Nav) -> Result<(), String> {
    let w = tab(&app, id)?;
    match action {
        Nav::Back => w.eval("history.back()"),
        Nav::Forward => w.eval("history.forward()"),
        Nav::Reload => w.reload(),
    }
    .map_err(|e| e.to_string())
}

/// Opens a blocked site anyway, for this session only (the owner clicked "Open anyway").
#[tauri::command]
pub fn browser_allow_site(host: String) {
    safety::allow(&host);
}

/// Loads the tab's address over http, for this host until quit (the owner clicked "Load
/// anyway" after https failed). The tab navigates once every tab has the new rules, so the
/// upgrade rule cannot turn the load back into https.
#[tauri::command]
pub fn browser_allow_http(app: AppHandle, id: u32, url: String) -> Result<(), String> {
    let http = https::allow_http(&url)?;
    tab(&app, id)?;
    adblock::refresh_safety(&app, move |app| {
        if let Ok(w) = tab(app, id) {
            let _ = w.navigate(http);
        }
    });
    Ok(())
}

/// Puts a tab to sleep: closes its page; the tab row stays. No page open is fine.
#[tauri::command]
pub fn browser_close(app: AppHandle, id: u32) -> Result<(), String> {
    if let Ok(mut g) = VISIBLE.lock()
        && *g == Some(id)
    {
        *g = None;
    }
    tabs::close_webview(&app, id)
}

/// Closes every tab webview. Called when the main page (re)loads: a reload resets the UI's
/// list of open tabs, so tabs that stayed open would be unknown to it ("already open", or a
/// stale page left on top). Both sides then start empty, and the UI opens the visible tab again.
pub fn close_all(app: &AppHandle) {
    if let Ok(mut g) = VISIBLE.lock() {
        *g = None;
    }
    for (name, w) in app.webviews() {
        if is_tab_label(&name) {
            let _ = w.close();
        }
    }
}

fn is_tab_label(name: &str) -> bool {
    name.strip_prefix("browser-")
        .is_some_and(|n| n.parse::<u32>().is_ok())
}

/// Moves keyboard focus from a page back to the main webview (⌘L then focuses the address field).
#[tauri::command]
pub fn browser_focus_main(app: AppHandle) -> Result<(), String> {
    app.get_webview("main")
        .ok_or("no main webview")?
        .set_focus()
        .map_err(|e| e.to_string())
}

/// The webview label for tab `id`. Ids cross IPC as `u32`, so a label is always `browser-<n>`.
pub fn label(id: u32) -> String {
    format!("browser-{id}")
}

/// Address-field text to a URL: a full http(s) URL as it is; text with a dot and no spaces
/// gets `https://`; anything else is a Google search. `None` for blank input.
pub fn to_url(input: &str) -> Option<Url> {
    let text = input.trim();
    if text.is_empty() {
        return None;
    }
    if let Ok(url) = Url::parse(text)
        && matches!(url.scheme(), "http" | "https")
    {
        return Some(url);
    }
    if text.contains('.')
        && !text.contains(char::is_whitespace)
        && let Ok(url) = Url::parse(&format!("https://{text}"))
    {
        return Some(url);
    }
    Url::parse_with_params("https://www.google.com/search", &[("q", text)]).ok()
}

/// Pages may only load web content, never app, asset or file URLs. WebKit asks this for every
/// frame, so the web-content schemes iframes use (`about:`, `blob:`, `data:`) are allowed too.
pub fn allowed_nav(url: &Url) -> bool {
    matches!(url.scheme(), "http" | "https" | "about" | "blob" | "data")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn back_to_start_only_at_the_first_entry_with_pages_ahead() {
        assert!(at_start(false, true)); // Back from the first page
        assert!(!at_start(false, false)); // the first open
        assert!(!at_start(true, false)); // a page navigated to about:blank
        assert!(!at_start(true, true));
    }

    #[test]
    fn to_url_rules() {
        let u = |s: &str| to_url(s).map(|u| u.to_string());
        assert_eq!(
            u("https://example.com/a?b=1"),
            Some("https://example.com/a?b=1".into())
        );
        assert_eq!(u("http://example.com"), Some("http://example.com/".into()));
        assert_eq!(u("  example.com/x  "), Some("https://example.com/x".into()));
        assert_eq!(
            u("rust lang"),
            Some("https://www.google.com/search?q=rust+lang".into())
        );
        assert_eq!(
            u("a&b=c"),
            Some("https://www.google.com/search?q=a%26b%3Dc".into())
        );
        for s in [
            "localhost:3000",
            "javascript:alert(1)",
            "file:///etc/passwd",
            "about:blank",
        ] {
            assert!(
                u(s).unwrap()
                    .starts_with("https://www.google.com/search?q="),
                "{s}"
            );
        }
        assert_eq!(u("   "), None);
    }

    #[test]
    fn only_web_navigation_is_allowed() {
        let ok = |s: &str| allowed_nav(&s.parse().unwrap());
        assert!(ok("https://a.com") && ok("http://a.com") && ok("about:blank"));
        for s in [
            "file:///etc/passwd",
            "javascript:alert(1)",
            "tauri://localhost",
            "ipc://localhost",
            "asset://localhost/x",
            "big-app://x",
        ] {
            assert!(!ok(s), "{s}");
        }
    }

    /// The check runs for every frame, so web-content iframes must load.
    #[test]
    fn web_content_frames_are_allowed() {
        let ok = |s: &str| allowed_nav(&s.parse().unwrap());
        for s in [
            "about:srcdoc",
            "about:blank#x",
            "blob:https://a.com/1b2c",
            "data:text/html,x",
        ] {
            assert!(ok(s), "{s}");
        }
    }

    #[test]
    fn labels_are_browser_dash_number() {
        assert_eq!(label(7), "browser-7");
    }

    #[test]
    fn close_all_matches_tab_labels_only() {
        assert!(is_tab_label(&label(7)));
        assert!(is_tab_label(&label(PRIVATE_BASE)));
        assert!(!is_tab_label("main"));
        assert!(!is_tab_label("capture"));
        assert!(!is_tab_label("browser-"));
        assert!(!is_tab_label("browser-x"));
    }
}
