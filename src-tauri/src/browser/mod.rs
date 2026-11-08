//! Browser workspace (privacy-critical): child webviews `browser-<id>` in the main window.
//! Pages get no IPC grants (capabilities/main.json targets the `main` webview only), no app
//! scripts other than the fixed history calls, and no app events.
use tauri::Url;

/// The webview label for tab `id`. Ids cross IPC as `u32`, so a label is always `browser-<n>`.
pub fn label(id: u32) -> String {
    format!("browser-{id}")
}

/// Address-field text to a URL: a full http(s) URL as it is; text with a dot and no spaces
/// gets `https://`; anything else is a DuckDuckGo search. `None` for blank input.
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
    Url::parse_with_params("https://duckduckgo.com/", &[("q", text)]).ok()
}

/// Pages may only go to web addresses (and the empty page), never app or file URLs.
pub fn allowed_nav(url: &Url) -> bool {
    matches!(url.scheme(), "http" | "https") || url.as_str() == "about:blank"
}

#[cfg(test)]
mod tests {
    use super::*;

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
            Some("https://duckduckgo.com/?q=rust+lang".into())
        );
        assert_eq!(
            u("a&b=c"),
            Some("https://duckduckgo.com/?q=a%26b%3Dc".into())
        );
        for s in [
            "localhost:3000",
            "javascript:alert(1)",
            "file:///etc/passwd",
            "about:blank",
        ] {
            assert!(
                u(s).unwrap().starts_with("https://duckduckgo.com/?q="),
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
            "data:text/html,x",
            "ipc://localhost",
        ] {
            assert!(!ok(s), "{s}");
        }
    }

    #[test]
    fn labels_are_browser_dash_number() {
        assert_eq!(label(7), "browser-7");
    }
}
