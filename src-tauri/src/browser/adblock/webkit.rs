//! WebKit glue for the ad blocker (macOS only). All `unsafe` of the blocker is in this file.
//! Lists are compiled by WebKit's `WKContentRuleListStore` (kept on disk, so later starts only
//! look them up) and attached to each tab's own `WKUserContentController`.
use block2::RcBlock;
use objc2::MainThreadMarker;
use objc2::rc::Retained;
use objc2_foundation::{NSArray, NSError, NSString};
use objc2_web_kit::{WKContentRuleList, WKContentRuleListStore, WKUserContentController};
use std::cell::RefCell;
use tauri::{AppHandle, Webview};

thread_local! {
    /// Lists WebKit has ready, in the order they became ready. Main thread only: written by
    /// the store's completion handlers, read by `attach`, both on the main thread.
    static READY: RefCell<Vec<Retained<WKContentRuleList>>> = const { RefCell::new(Vec::new()) };
    /// The safety list (https upgrade, third-party cookies), on every tab. Main thread only.
    static SAFETY: RefCell<Option<Retained<WKContentRuleList>>> = const { RefCell::new(None) };
}

/// Compiles the safety list (same id each time: it replaces the stored one), gives it to every
/// tab, then runs `then`. Must run on the main thread.
pub fn compile_safety(app: AppHandle, json: String, then: Box<dyn FnOnce(&AppHandle)>) {
    let Some(store) = store() else { return };
    let then = std::cell::Cell::new(Some(then));
    let done = RcBlock::new(move |list: *mut WKContentRuleList, err: *mut NSError| {
        // SAFETY: WebKit passes either null or a valid rule list; `retain` keeps it alive.
        match unsafe { Retained::retain(list) } {
            Some(list) if MainThreadMarker::new().is_some() => {
                SAFETY.with_borrow_mut(|s| *s = Some(list));
                super::reattach_all(&app);
            }
            Some(_) => eprintln!("safety list: WebKit answered off the main thread"),
            None => {
                // SAFETY: WebKit passes either null or a valid NSError, alive for this call.
                let why = unsafe { err.as_ref() }.map(|e| e.localizedDescription().to_string());
                eprintln!("safety list: WebKit did not compile it: {why:?}");
            }
        }
        if let Some(f) = then.take() {
            f(&app);
        }
    });
    let (id, json) = (NSString::from_str("safety"), NSString::from_str(&json));
    // SAFETY: all arguments are valid objects; WebKit copies/retains them for the call.
    unsafe {
        store.compileContentRuleListForIdentifier_encodedContentRuleList_completionHandler(
            Some(&id),
            Some(&json),
            Some(&done),
        )
    };
}

fn store() -> Option<Retained<WKContentRuleListStore>> {
    let Some(mtm) = MainThreadMarker::new() else {
        eprintln!("ad blocker: not on the main thread, lists not loaded");
        return None;
    };
    // SAFETY: called on the main thread, which `mtm` proves.
    let store = unsafe { WKContentRuleListStore::defaultStore(mtm) };
    if store.is_none() {
        eprintln!("ad blocker: no WebKit rule list store");
    }
    store
}

/// Asks WebKit which lists it has stored: removes our old ones, and loads the current ones
/// without converting when all are there (else converts first). Must run on the main thread.
pub fn start(app: AppHandle, hash: String) {
    let Some(store) = store() else { return };
    let store2 = store.clone();
    let have = RcBlock::new(move |ids: *mut NSArray<NSString>| {
        // SAFETY: WebKit passes either null or a valid array of strings, alive for this call.
        let ids: Vec<String> = unsafe { ids.as_ref() }
            .map(|a| a.to_vec().iter().map(|s| s.to_string()).collect())
            .unwrap_or_default();
        let plan = super::plan(&ids, &hash);
        for id in &plan.stale {
            remove(&store2, id);
        }
        match plan.complete {
            Some(ids) => open(app.clone(), ids.into_iter().map(|id| (id, None)).collect()),
            None => super::convert_and_compile(app.clone(), hash.clone()),
        }
    });
    // SAFETY: `have` is a valid block; WebKit copies it for the call.
    unsafe { store.getAvailableContentRuleListIdentifiers(Some(&have)) };
}

fn remove(store: &WKContentRuleListStore, id: &str) {
    let name = id.to_string();
    let done = RcBlock::new(move |err: *mut NSError| {
        // SAFETY: WebKit passes either null or a valid NSError, alive for this call.
        if let Some(e) = unsafe { err.as_ref() } {
            eprintln!(
                "ad blocker: could not remove old list {name}: {}",
                e.localizedDescription()
            );
        }
    });
    // SAFETY: the id string and `done` are valid objects; WebKit copies them for the call.
    unsafe {
        store.removeContentRuleListForIdentifier_completionHandler(
            Some(&NSString::from_str(id)),
            Some(&done),
        )
    };
}

/// Looks up each list by id; compiles it from its JSON when WebKit lacks it (no JSON: the
/// list was reported stored, so a miss is only logged). Must run on the main thread.
pub fn open(app: AppHandle, lists: Vec<(String, Option<String>)>) {
    let Some(store) = store() else { return };
    for (id, json) in lists {
        let id = NSString::from_str(&id);
        let (store2, id2, app2) = (store.clone(), id.clone(), app.clone());
        let found = RcBlock::new(move |list: *mut WKContentRuleList, _: *mut NSError| {
            // SAFETY: WebKit passes either null or a valid rule list; `retain` keeps it alive.
            match (unsafe { Retained::retain(list) }, &json) {
                (Some(list), _) => ready(&app2, list),
                (None, Some(json)) => compile(&store2, &id2, json, app2.clone()),
                (None, None) => eprintln!("ad blocker: stored list {id2} is gone"),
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

/// Replaces the tab's lists with the safety list and the ready ad-block ones (none of those
/// when `host` is switched off).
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
                SAFETY.with_borrow(|s| s.iter().for_each(|l| c.addContentRuleList(l)));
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
