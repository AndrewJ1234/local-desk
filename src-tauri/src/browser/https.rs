//! Secure connections and less tracking for browser tabs: a WebKit rule list that upgrades
//! http to https (except local devices and hosts the owner loaded anyway this session) and
//! blocks third-party cookies, and the removal of tracking parameters from addresses.
//! All local: no network.
use serde_json::{Value, json};
use std::collections::BTreeSet;
use std::sync::Mutex;
use tauri::Url;

/// Hosts the owner chose to load over http anyway; memory only, cleared on quit.
static HTTP_OK: Mutex<BTreeSet<String>> = Mutex::new(BTreeSet::new());

/// Local devices and networks: never upgraded (they rarely have https).
const LOCAL: &[&str] = &[
    "^http://localhost[:/]",
    "^http://127\\.",
    "^http://10\\.",
    "^http://192\\.168\\.",
    "^http://169\\.254\\.",
    "^http://172\\.1[6-9]\\.",
    "^http://172\\.2[0-9]\\.",
    "^http://172\\.3[01]\\.",
    "^http://\\[::1\\]",
    "^http://[^/:]+\\.local[:/]",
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
/// cancels only the rules above it, so the cookie rule comes last.
fn rules_for(http_ok: &BTreeSet<String>) -> String {
    let ignore = |filter: String| json!({"trigger": {"url-filter": filter}, "action": {"type": "ignore-previous-rules"}});
    let mut rules: Vec<Value> =
        vec![json!({"trigger": {"url-filter": "^http://"}, "action": {"type": "make-https"}})];
    rules.extend(LOCAL.iter().map(|f| ignore(f.to_string())));
    for host in http_ok {
        let h = host.replace('.', "\\.");
        rules.push(ignore(format!("^http://{h}[:/]")));
        rules.push(ignore(format!("^http://[^/]*\\.{h}[:/]")));
    }
    rules.push(json!({"trigger": {"url-filter": ".*", "load-type": ["third-party"]}, "action": {"type": "block-cookies"}}));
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
        assert_eq!(v.last().unwrap()["action"]["type"], "block-cookies");
        assert_eq!(v.last().unwrap()["trigger"]["load-type"][0], "third-party");
        let filters: Vec<&str> = v
            .iter()
            .filter(|r| r["action"]["type"] == "ignore-previous-rules")
            .map(|r| r["trigger"]["url-filter"].as_str().unwrap())
            .collect();
        assert!(filters.contains(&"^http://192\\.168\\."));
        assert!(filters.contains(&"^http://old\\.example[:/]"));
        assert!(filters.contains(&"^http://[^/]*\\.old\\.example[:/]"));
        // WebKit's rule regex has no alternation.
        assert!(v.iter().all(|r| !r.to_string().contains('|')));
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
