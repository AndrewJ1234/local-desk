//! A tab's https load that could not connect securely: tells the UI, which offers to load the
//! page over http. WebKit reports it to the navigation delegate's
//! `webView:didFailProvisionalNavigation:withError:`, which wry's delegate class does not
//! implement, so it is added to that class at runtime (added, not swapped: if a later wry adds
//! the method, ours is skipped and logged, and the https upgrade still works). macOS only.
//! All `unsafe` of this feature is in this file.
use objc2::ffi::class_addMethod;
use objc2::runtime::{AnyClass, AnyObject, Imp, Sel};
use objc2::{msg_send, sel};
use objc2_foundation::{NSError, NSString};
use serde::Serialize;
use std::collections::HashMap;
use std::sync::{Mutex, Once, OnceLock};
use tauri::{AppHandle, Emitter, EventTarget, Webview};

/// Each open tab's WKWebView (as an address) and its tab id.
static TABS: Mutex<Option<HashMap<usize, u32>>> = Mutex::new(None);
static APP: OnceLock<AppHandle> = OnceLock::new();
static INSTALL: Once = Once::new();

/// NSURLError codes that mean "no secure connection here": TLS failures (-1200 to -1206),
/// cannot connect (-1004), and an app transport security refusal (-1022).
fn no_secure_connection(code: isize) -> bool {
    (-1206..=-1200).contains(&code) || code == -1004 || code == -1022
}

#[derive(Serialize, Clone)]
struct Insecure {
    id: u32,
    url: String,
}

fn tabs() -> std::sync::MutexGuard<'static, Option<HashMap<usize, u32>>> {
    TABS.lock().unwrap_or_else(|e| e.into_inner())
}

/// Watches the tab's failed loads. Call once per opened tab webview, before it loads a page.
/// WebKit asks the delegate which methods it has when the delegate is set, and wry sets it as
/// the webview is made: so the method is added before the first tab is built (`install`).
pub fn watch(app: &AppHandle, webview: &Webview, id: u32) {
    let _ = APP.set(app.clone());
    let r = webview.with_webview(move |pw| {
        tabs()
            .get_or_insert_default()
            .insert(pw.inner() as usize, id);
    });
    if let Err(e) = r {
        eprintln!("https fallback: could not reach the tab: {e}");
    }
}

/// Forgets a closed tab.
pub fn forget(id: u32) {
    if let Some(m) = tabs().as_mut() {
        m.retain(|_, v| *v != id);
    }
}

/// Adds the method to wry's delegate class, once. The class exists by now: the main window's
/// webview uses it.
pub fn install() {
    INSTALL.call_once(|| {
        let Some(cls) = AnyClass::get(c"WryNavigationDelegate") else {
            return eprintln!("https fallback: wry's delegate class not found");
        };
        let sel = sel!(webView:didFailProvisionalNavigation:withError:);
        // SAFETY: `failed` has the C signature of this selector (self, _cmd, three objects,
        // void return), matching the type encoding "v@:@@@".
        let added = unsafe {
            let imp: Imp =
                std::mem::transmute(failed as unsafe extern "C-unwind" fn(_, _, _, _, _));
            class_addMethod(
                cls as *const AnyClass as *mut AnyClass,
                sel,
                imp,
                c"v@:@@@".as_ptr(),
            )
        };
        if !added.as_bool() {
            eprintln!("https fallback: wry already handles failed loads; ours not added");
        }
    });
}

unsafe extern "C-unwind" fn failed(
    _this: &AnyObject,
    _cmd: Sel,
    webview: *mut AnyObject,
    _navigation: *mut AnyObject,
    error: *mut NSError,
) {
    // SAFETY: WebKit passes a valid NSError (or null), alive for this call.
    let Some(error) = (unsafe { error.as_ref() }) else {
        return;
    };
    if !no_secure_connection(error.code()) {
        return;
    }
    let Some(id) = tabs()
        .as_ref()
        .and_then(|m| m.get(&(webview as usize)).copied())
    else {
        return;
    };
    // SAFETY: `userInfo` is an NSDictionary; `objectForKey:` returns an NSString or nil for
    // this key, alive while `error` is.
    let url: Option<String> = unsafe {
        let info: *mut AnyObject = msg_send![error, userInfo];
        let key = NSString::from_str("NSErrorFailingURLStringKey");
        let s: *mut NSString = msg_send![info, objectForKey: &*key];
        s.as_ref().map(|s| s.to_string())
    };
    let Some(url) = url.filter(|u| u.starts_with("https://")) else {
        return;
    };
    if let Some(app) = APP.get() {
        let _ = app.emit_to(
            EventTarget::webview("main"),
            "browser://insecure",
            Insecure { id, url },
        );
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_connection_and_tls_failures_count() {
        for c in [-1200, -1202, -1206, -1004, -1022] {
            assert!(no_secure_connection(c), "{c}");
        }
        for c in [-999, -1001, -1003, -1009, -1199, -1207, 0] {
            assert!(!no_secure_connection(c), "{c}");
        }
    }
}
