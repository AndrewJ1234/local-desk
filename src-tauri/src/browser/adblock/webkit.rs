//! WebKit glue for the ad blocker (macOS only). All `unsafe` of the blocker is in this file.
//! Lists are compiled by WebKit's `WKContentRuleListStore` (kept on disk, so later starts only
//! look them up) and attached to each tab's own `WKUserContentController`.
use block2::RcBlock;
use objc2::MainThreadMarker;
use objc2::rc::Retained;
use objc2_foundation::{NSError, NSString};
use objc2_web_kit::{WKContentRuleList, WKContentRuleListStore, WKUserContentController};
use std::cell::RefCell;
use tauri::{AppHandle, Webview};

thread_local! {
    /// Lists WebKit has ready, in the order they became ready. Main thread only: written by
    /// the store's completion handlers, read by `attach`, both on the main thread.
    static READY: RefCell<Vec<Retained<WKContentRuleList>>> = const { RefCell::new(Vec::new()) };
}

/// Looks up each list by id and compiles the missing ones. Must run on the main thread.
pub fn start(app: AppHandle, lists: Vec<(String, String)>) {
    let Some(mtm) = MainThreadMarker::new() else {
        eprintln!("ad blocker: not on the main thread, lists not loaded");
        return;
    };
    // SAFETY: called on the main thread, which `mtm` proves.
    let Some(store) = (unsafe { WKContentRuleListStore::defaultStore(mtm) }) else {
        eprintln!("ad blocker: no WebKit rule list store");
        return;
    };
    for (id, json) in lists {
        let id = NSString::from_str(&id);
        let (store2, id2, app2) = (store.clone(), id.clone(), app.clone());
        let found = RcBlock::new(move |list: *mut WKContentRuleList, _: *mut NSError| {
            // SAFETY: WebKit passes either null or a valid rule list; `retain` keeps it alive.
            match unsafe { Retained::retain(list) } {
                Some(list) => ready(&app2, list),
                None => compile(&store2, &id2, &json, app2.clone()),
            }
        });
        // SAFETY: `id` and `found` are valid objects; WebKit copies/retains them for the call.
        unsafe {
            store.lookUpContentRuleListForIdentifier_completionHandler(Some(&id), Some(&found))
        };
    }
}

fn compile(store: &WKContentRuleListStore, id: &NSString, json: &str, app: AppHandle) {
    let done = RcBlock::new(move |list: *mut WKContentRuleList, err: *mut NSError| {
        // SAFETY: WebKit passes either null or a valid rule list; `retain` keeps it alive.
        if let Some(list) = unsafe { Retained::retain(list) } {
            return ready(&app, list);
        }
        // SAFETY: WebKit passes either null or a valid NSError, alive for this call.
        let why = unsafe { err.as_ref() }.map(|e| e.localizedDescription().to_string());
        eprintln!("ad blocker: WebKit did not compile a list: {why:?}");
    });
    let json = NSString::from_str(json);
    // SAFETY: all arguments are valid objects; WebKit copies/retains them for the call.
    unsafe {
        store.compileContentRuleListForIdentifier_encodedContentRuleList_completionHandler(
            Some(id),
            Some(&json),
            Some(&done),
        )
    };
}

/// A list is ready: keep it and give it to the tabs that are already open.
fn ready(app: &AppHandle, list: Retained<WKContentRuleList>) {
    if MainThreadMarker::new().is_none() {
        eprintln!("ad blocker: WebKit answered off the main thread, list ignored");
        return;
    }
    READY.with_borrow_mut(|lists| lists.push(list));
    super::reattach_all(app);
}

/// Replaces the tab's lists with the ready ones, or none when `host` is switched off.
/// `with_webview` runs the closure on the main thread: at once when called there, else soon after.
pub fn attach(webview: &Webview, host: String) {
    let r = webview.with_webview(move |pw| {
        // SAFETY: on macOS `controller()` is this WKWebView's WKUserContentController, alive
        // while the webview lives; we are on the main thread inside `with_webview`.
        let Some(c) = (unsafe { (pw.controller() as *const WKUserContentController).as_ref() })
        else {
            return eprintln!("ad blocker: tab has no content controller");
        };
        READY.with_borrow(|lists| {
            let n = super::lists_to_attach(lists.len(), &host, &super::off_hosts());
            // SAFETY: `c` is valid (above) and each list is a retained WKContentRuleList.
            unsafe {
                c.removeAllContentRuleLists();
                for l in &lists[..n] {
                    c.addContentRuleList(l);
                }
            }
        });
    });
    if let Err(e) = r {
        eprintln!("ad blocker: could not reach the tab: {e}");
    }
}
