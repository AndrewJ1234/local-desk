//! Reads the Mac: front app, seconds since last input, and Chrome's front tab.
//! Privacy-critical: the URL read here goes straight to `sample::to_record`, which keeps
//! only the registrable domain.
use crate::habits::sample::BrowserTab;

const CHROME: &str = "com.google.Chrome";

/// Fixed script, no interpolation. Prints the URL, a newline, then `normal` or `incognito`.
const CHROME_SCRIPT: &str = r#"tell application id "com.google.Chrome"
  if (count of windows) is 0 then return ""
  set w to front window
  return (URL of active tab of w) & linefeed & (mode of w)
end tell"#;

pub fn parse_osascript(stdout: &str, status_ok: bool) -> BrowserTab {
    let mut lines = stdout.lines();
    let url = lines
        .next()
        .map(str::trim)
        .filter(|u| status_ok && !u.is_empty());
    BrowserTab {
        url: url.map(str::to_string),
        private: status_ok && lines.next().is_some_and(|m| m.trim() == "incognito"),
    }
}

/// (bundle id, name, pid) of the frontmost app.
pub fn frontmost_app() -> Option<(String, String, i32)> {
    let app = objc2_app_kit::NSWorkspace::sharedWorkspace().frontmostApplication()?;
    let bundle = app
        .bundleIdentifier()
        .map(|s| s.to_string())
        .unwrap_or_default();
    let name = app
        .localizedName()
        .map(|s| s.to_string())
        .unwrap_or_else(|| bundle.clone());
    Some((bundle, name, app.processIdentifier()))
}

/// Seconds since the last keyboard or mouse input in this login session.
pub fn idle_seconds() -> u64 {
    use objc2_core_graphics::{CGEventSource, CGEventSourceStateID, CGEventType};
    // kCGAnyInputEventType = ~0
    let s = CGEventSource::seconds_since_last_event_type(
        CGEventSourceStateID::CombinedSessionState,
        CGEventType(u32::MAX),
    );
    s.max(0.0) as u64
}

/// Chrome's front tab. Safari is never asked: its scripting cannot tell a private window
/// apart, so Safari counts as an app only (never a site).
pub fn browser_tab(bundle_id: &str) -> Option<BrowserTab> {
    if bundle_id != CHROME {
        return None;
    }
    let out = std::process::Command::new("/usr/bin/osascript")
        .args(["-e", CHROME_SCRIPT])
        .output()
        .ok()?;
    Some(parse_osascript(
        &String::from_utf8_lossy(&out.stdout),
        out.status.success(),
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn chrome_output() {
        let t = parse_osascript("https://x.com/a,b\nnormal\n", true);
        assert_eq!(
            t,
            BrowserTab {
                url: Some("https://x.com/a,b".into()),
                private: false
            }
        );
        assert!(parse_osascript("https://x.com/\nincognito\n", true).private);
    }

    #[test]
    fn refused_or_empty_is_unknown() {
        let unknown = BrowserTab {
            url: None,
            private: false,
        };
        assert_eq!(parse_osascript("", false), unknown);
        assert_eq!(
            parse_osascript("execution error: Not authorized", false),
            unknown
        );
        assert_eq!(parse_osascript("\n", true), unknown);
    }
}
