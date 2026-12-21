//! Secure connections and less tracking for browser tabs: a WebKit rule list that upgrades
//! http to https (except local devices and hosts the owner loaded anyway this session) and
//! blocks third-party cookies and public pages' requests to your own devices, and the removal
//! of tracking parameters from addresses.
//! All local: no network.
use serde_json::{Value, json};
use std::collections::BTreeSet;
use std::sync::Mutex;
use tauri::Url;

/// Hosts the owner chose to load over http anyway; memory only, cleared on quit.
static HTTP_OK: Mutex<BTreeSet<String>> = Mutex::new(BTreeSet::new());

/// Local devices and networks, as the host part of a rule regex: never upgraded (they rarely
/// have https), and public pages may not reach them. Whole addresses only, so a public name
/// like `10.example.com` is not local. WebKit's rule regex has no `|` or `{n}`.
const LOCAL: &[&str] = &[
    "localhost\\.?",
    "0\\.0\\.0\\.0",
    "127\\.[0-9]+\\.[0-9]+\\.[0-9]+",
    "10\\.[0-9]+\\.[0-9]+\\.[0-9]+",
    "192\\.168\\.[0-9]+\\.[0-9]+",
    "169\\.254\\.[0-9]+\\.[0-9]+",
    "172\\.1[6-9]\\.[0-9]+\\.[0-9]+",
    "172\\.2[0-9]\\.[0-9]+\\.[0-9]+",
    "172\\.3[01]\\.[0-9]+\\.[0-9]+",
    // 100.64.0.0/10: carrier-grade NAT and Tailscale.
    "100\\.6[4-9]\\.[0-9]+\\.[0-9]+",
    "100\\.[7-9][0-9]\\.[0-9]+\\.[0-9]+",
    "100\\.1[01][0-9]\\.[0-9]+\\.[0-9]+",
    "100\\.12[0-7]\\.[0-9]+\\.[0-9]+",
    "\\[::1?\\]",
    "\\[::ffff:[0-9a-f.:]+\\]",
    "\\[f[cd][0-9a-f:]*\\]",
    "\\[fe[89ab][0-9a-f:]*\\]",
    "[^/:@]+\\.local\\.?",
];

/// What follows a host in a URL WebKit matches: an optional port, then the path.
const END: &str = "(:[0-9]+)?/";

/// What a page can load from a device. A `document` here is an iframe: a page the tab itself
/// opens becomes the top URL and so is spared by `unless-top-url`. That includes a public page's
/// script moving the whole tab to a device address: not covered (would need the click's origin). Names WebKit has known since
/// macOS 11 only: one unknown name would fail the whole list (`raw` covers fetch and sockets).
const FROM_DEVICES: &[&str] = &[
    "document",
    "image",
    "style-sheet",
    "script",
    "font",
    "raw",
    "svg-document",
    "media",
];

/// Query parameters that only track where a click came from.
pub const TRACKING: &[&str] = &[
    "fbclid", "gclid", "dclid", "msclkid", "mc_eid", "igshid", "yclid", "_hsenc", "_hsmi",
    "ref_src",
];

fn is_tracking(key: &str) -> bool {
    key.starts_with("utm_") || TRACKING.contains(&key)
}

/// The rule list (WebKit content-blocker JSON). Order matters: `ignore-previous-rules`
/// cancels only the rules above it, so the cookie and device rules come after those.
fn rules_for(http_ok: &BTreeSet<String>) -> String {
    let ignore = |filter: String| json!({"trigger": {"url-filter": filter}, "action": {"type": "ignore-previous-rules"}});
    let mut rules: Vec<Value> =
        vec![json!({"trigger": {"url-filter": "^http://"}, "action": {"type": "make-https"}})];
    rules.extend(LOCAL.iter().map(|h| ignore(format!("^http://{h}{END}"))));
    for host in http_ok {
        let h = host.replace('.', "\\.");
        rules.push(ignore(format!("^http://{h}[:/]")));
        rules.push(ignore(format!("^http://[^/]*\\.{h}[:/]")));
    }
    rules.push(json!({"trigger": {"url-filter": ".*", "load-type": ["third-party"]}, "action": {"type": "block-cookies"}}));
    // A page on your own network may still reach it; a public one may not (router and local
    // service attacks on literal local addresses). A top URL with a user name or password in it
    // is never local; a device URL with one is still caught.
    let local_top: Vec<String> = LOCAL
        .iter()
        .map(|h| format!("^https?://{h}{END}"))
        .collect();
    for scheme in ["https?", "wss?"] {
        for h in LOCAL {
            rules.push(json!({
                "trigger": {"url-filter": format!("^{scheme}://([^/@]*@)?{h}{END}"), "resource-type": FROM_DEVICES, "unless-top-url": local_top},
                "action": {"type": "block"}
            }));
        }
    }
    Value::Array(rules).to_string()
}

/// The rule list for now.
pub fn rules() -> String {
    rules_for(&HTTP_OK.lock().unwrap_or_else(|e| e.into_inner()))
}

/// A host name WebKit and the rule regex can take as is: letters, digits, dots, dashes.
fn valid_host(host: &str) -> bool {
    !host.is_empty()
        && host
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'.' || b == b'-')
}

/// Loads `url`'s host over http until the app quits; returns the http address to load.
pub fn allow_http(url: &str) -> Result<Url, String> {
    let mut u = Url::parse(url).map_err(|e| e.to_string())?;
    let host = u.host_str().unwrap_or_default().to_lowercase();
    if !valid_host(&host) || !matches!(u.scheme(), "http" | "https") {
        return Err(format!("not a web address: {url}"));
    }
    u.set_scheme("http").map_err(|_| "no http address")?;
    HTTP_OK
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .insert(host);
    Ok(u)
}

/// `url` without tracking parameters, or `None` when it has none.
pub fn clean_url(url: &Url) -> Option<Url> {
    if !url.query_pairs().any(|(k, _)| is_tracking(&k)) {
        return None;
    }
    let kept: Vec<(String, String)> = url
        .query_pairs()
        .filter(|(k, _)| !is_tracking(k))
        .map(|(k, v)| (k.into_owned(), v.into_owned()))
        .collect();
    let mut u = url.clone();
    if kept.is_empty() {
        u.set_query(None);
    } else {
        u.query_pairs_mut().clear().extend_pairs(kept);
    }
    Some(u)
}

/// Runs in each page (main frame) before its own scripts: strips the same parameters from a
/// link as it is clicked. Fixed text; no IPC.
pub fn link_script() -> String {
    let names = serde_json::to_string(TRACKING).unwrap_or_else(|_| "[]".into());
    format!(
        r#"(() => {{
  const N = {names};
  const strip = (a) => {{
    try {{
      const u = new URL(a.href);
      const bad = [...u.searchParams.keys()].filter((k) => k.startsWith("utm_") || N.includes(k));
      if (!bad.length) return;
      for (const k of bad) u.searchParams.delete(k);
      a.href = u.href;
    }} catch {{}}
  }};
  const on = (e) => {{
    const a = e.target instanceof Element ? e.target.closest("a[href]") : null;
    if (a) strip(a);
  }};
  addEventListener("click", on, true);
  addEventListener("auxclick", on, true);
}})();"#
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn url(s: &str) -> Url {
        Url::parse(s).unwrap()
    }

    #[test]
    fn rules_upgrade_then_spare_local_and_allowed_then_block_cookies() {
        let ok = BTreeSet::from(["old.example".to_string()]);
        let v: Vec<Value> = serde_json::from_str(&rules_for(&ok)).unwrap();
        assert_eq!(v[0]["action"]["type"], "make-https");
        let cookies = v
            .iter()
            .position(|r| r["action"]["type"] == "block-cookies")
            .unwrap();
        assert_eq!(v[cookies]["trigger"]["load-type"][0], "third-party");
        let last_ignore = v
            .iter()
            .rposition(|r| r["action"]["type"] == "ignore-previous-rules");
        assert!(
            last_ignore < Some(cookies),
            "an ignore rule would cancel the cookie rule"
        );
        let filters: Vec<&str> = v
            .iter()
            .filter(|r| r["action"]["type"] == "ignore-previous-rules")
            .map(|r| r["trigger"]["url-filter"].as_str().unwrap())
            .collect();
        assert!(filters.contains(&"^http://192\\.168\\.[0-9]+\\.[0-9]+(:[0-9]+)?/"));
        assert!(filters.contains(&"^http://old\\.example[:/]"));
        assert!(filters.contains(&"^http://[^/]*\\.old\\.example[:/]"));
        // WebKit's rule regex has no alternation.
        assert!(v.iter().all(|r| !r.to_string().contains('|')));
    }

    #[test]
    fn public_pages_cannot_reach_local_devices_but_local_pages_can() {
        let v: Vec<Value> = serde_json::from_str(&rules_for(&BTreeSet::new())).unwrap();
        let blocks: Vec<&Value> = v
            .iter()
            .filter(|r| r["action"]["type"] == "block")
            .collect();
        assert_eq!(blocks.len(), 2 * LOCAL.len());
        for b in &blocks {
            // Every rule spares pages that are themselves local.
            assert_eq!(
                b["trigger"]["unless-top-url"].as_array().unwrap().len(),
                LOCAL.len()
            );
            assert_eq!(b["trigger"]["resource-type"], json!(FROM_DEVICES));
        }
        // What the regexes match, checked with the regex crate (same subset as WebKit's).
        let any = |pats: Vec<String>, url: &str| {
            pats.iter()
                .any(|p| regex::Regex::new(p).unwrap().is_match(url))
        };
        let block: Vec<String> = blocks
            .iter()
            .map(|r| r["trigger"]["url-filter"].as_str().unwrap().to_string())
            .collect();
        let top: Vec<String> = blocks[0]["trigger"]["unless-top-url"]
            .as_array()
            .unwrap()
            .iter()
            .map(|t| t.as_str().unwrap().to_string())
            .collect();
        for url in [
            "http://192.168.1.1/",
            "http://a:b@192.168.1.1/cgi",
            "http://localhost:3000/api",
            "http://localhost./x",
            "http://0.0.0.0:8080/",
            "https://10.0.0.5/",
            "ws://127.0.0.1:9222/devtools",
            "http://100.100.1.2/",
            "http://[::1]:8000/",
            "http://[fd12:3456::1]/",
            "http://[fe80::1]/",
            "http://printer.local./",
            "http://172.20.1.1/",
        ] {
            assert!(any(block.clone(), url), "should be a device: {url}");
        }
        for url in [
            "https://10.evil.com/",
            "https://192.168.1.1.evil.com/",
            "https://localhost.evil.com/",
            "https://example.com/",
            "http://172.32.0.1/",
            "http://100.128.0.1/",
        ] {
            assert!(!any(block.clone(), url), "should be public: {url}");
            assert!(!any(top.clone(), url), "should be public: {url}");
        }
        assert!(any(top.clone(), "http://192.168.1.1/"));
        assert!(!any(top.clone(), "https://localhost:pw@evil.com/"));
        assert!(!any(top, "https://10.1.1.1@evil.com/"));
        // After every ignore rule, so none of them cancels a block.
        let first_block = v
            .iter()
            .position(|r| r["action"]["type"] == "block")
            .unwrap();
        assert!(
            v[first_block..]
                .iter()
                .all(|r| r["action"]["type"] != "ignore-previous-rules")
        );
    }

    #[test]
    fn allow_http_checks_the_host_and_gives_the_http_address() {
        assert_eq!(
            allow_http("https://Old.Example/a?b=1").unwrap().as_str(),
            "http://old.example/a?b=1"
        );
        assert!(rules().contains("old\\\\.example"));
        assert!(allow_http("file:///etc/passwd").is_err());
        assert!(allow_http("nonsense").is_err());
    }

    #[test]
    fn clean_url_drops_tracking_keeps_the_rest() {
        assert_eq!(
            clean_url(&url("https://a.com/p?utm_source=x&id=7&fbclid=y"))
                .unwrap()
                .as_str(),
            "https://a.com/p?id=7"
        );
        for p in TRACKING.iter().chain(&["utm_campaign"]) {
            assert_eq!(
                clean_url(&url(&format!("https://a.com/?{p}=1")))
                    .unwrap()
                    .as_str(),
                "https://a.com/"
            );
        }
        assert_eq!(clean_url(&url("https://a.com/?q=utm_source")), None);
        assert_eq!(clean_url(&url("https://a.com/")), None);
    }

    #[test]
    fn link_script_lists_the_same_parameters() {
        let s = link_script();
        assert!(TRACKING.iter().all(|p| s.contains(&format!("\"{p}\""))));
        assert!(!s.contains("__TAURI") && !s.contains("ipc"));
    }
}
