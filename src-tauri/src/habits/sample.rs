//! What one screen-time sample may record. Privacy-critical: only an app name and a
//! registrable domain (or a project folder name) leave this module; never a path, query,
//! title, or a private tab.

pub const IDLE_S: u64 = 120;

#[derive(Debug, Clone, PartialEq)]
pub struct BrowserTab {
    pub url: Option<String>,
    pub private: bool,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Sample {
    pub app: String,
    pub browser: Option<BrowserTab>,
    /// big-app's Code workspace only: the open project's folder name.
    pub project: Option<String>,
}

/// Last path component of the project folder; `None` for an empty or root path.
pub fn project_name(dir: &std::path::Path) -> Option<String> {
    dir.file_name()?.to_str().map(str::to_owned)
}

/// A sample of big-app itself. `shown` = (private, url) of the visible Browser tab.
/// `None` = record nothing (Browser with a private tab shown).
pub fn big_app_sample(
    ws: &str,
    shown: Option<(bool, Option<String>)>,
    project: Option<String>,
) -> Option<Sample> {
    let mut s = Sample {
        app: format!("big-app · {ws}"),
        browser: None,
        project: None,
    };
    match ws {
        "Browser" => match shown {
            Some((true, _)) => return None,
            Some((false, url)) => {
                s.browser = Some(BrowserTab {
                    url,
                    private: false,
                })
            }
            None => {}
        },
        "Code" => s.project = project,
        _ => {}
    }
    Some(s)
}

// ponytail: tiny two-level suffix list; use a public-suffix crate if odd domains show up.
const TWO_LEVEL: &[&str] = &["co.uk", "com.au", "co.jp", "co.nz", "com.br", "co.in"];

/// `https://news.bbc.co.uk/a?b` → `bbc.co.uk`. http(s) only; hosts without a dot are refused.
pub fn registrable_domain(url: &str) -> Option<String> {
    let rest = url
        .strip_prefix("https://")
        .or_else(|| url.strip_prefix("http://"))?;
    let authority = rest.split(['/', '?', '#']).next()?;
    let host = authority
        .rsplit('@')
        .next()?
        .split(':')
        .next()?
        .to_ascii_lowercase();
    let labels: Vec<&str> = host.split('.').filter(|l| !l.is_empty()).collect();
    if labels.len() < 2 {
        return None;
    }
    let last2 = labels[labels.len() - 2..].join(".");
    let keep = if TWO_LEVEL.contains(&last2.as_str()) && labels.len() >= 3 {
        3
    } else {
        2
    };
    Some(labels[labels.len() - keep..].join("."))
}

/// `None` = record nothing (idle, or a private tab — not even the app).
pub fn to_record(s: &Sample, idle_s: u64) -> Option<(String, Option<String>)> {
    if idle_s >= IDLE_S || s.browser.as_ref().is_some_and(|b| b.private) {
        return None;
    }
    let domain = s
        .browser
        .as_ref()
        .and_then(|b| b.url.as_deref())
        .and_then(registrable_domain);
    Some((s.app.clone(), domain.or_else(|| s.project.clone())))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn domain_only() {
        assert_eq!(
            registrable_domain("https://www.x.com/home?x=1").as_deref(),
            Some("x.com")
        );
        assert_eq!(
            registrable_domain("https://m.instagram.com/p/1").as_deref(),
            Some("instagram.com")
        );
        assert_eq!(
            registrable_domain("https://news.bbc.co.uk/a").as_deref(),
            Some("bbc.co.uk")
        );
        assert_eq!(
            registrable_domain("http://X.COM:8080/a").as_deref(),
            Some("x.com")
        );
        assert_eq!(
            registrable_domain("https://user:pw@x.com/").as_deref(),
            Some("x.com")
        );
        assert_eq!(registrable_domain("https://localhost:1420/"), None);
        assert_eq!(registrable_domain("file:///a"), None);
        assert_eq!(registrable_domain("about:blank"), None);
        assert_eq!(registrable_domain(""), None);
    }

    fn safari(url: Option<&str>, private: bool) -> Sample {
        Sample {
            app: "Safari".into(),
            browser: Some(BrowserTab {
                url: url.map(Into::into),
                private,
            }),
            project: None,
        }
    }

    #[test]
    fn idle_and_private_record_nothing() {
        let s = safari(Some("https://x.com/a"), false);
        assert_eq!(to_record(&s, 120), None);
        assert_eq!(
            to_record(&s, 119),
            Some(("Safari".into(), Some("x.com".into())))
        );
        assert_eq!(to_record(&safari(Some("https://x.com/a"), true), 0), None);
    }

    #[test]
    fn unknown_tab_counts_as_the_app() {
        assert_eq!(
            to_record(&safari(None, false), 0),
            Some(("Safari".into(), None))
        );
        let t = Sample {
            app: "Terminal".into(),
            browser: None,
            project: None,
        };
        assert_eq!(to_record(&t, 0), Some(("Terminal".into(), None)));
    }

    fn rec(s: Option<Sample>) -> Option<(String, Option<String>)> {
        to_record(&s?, 0)
    }

    #[test]
    fn big_app_browser_reports_domain_only() {
        let url = || Some("https://www.instagram.com/p/1".to_string());
        assert_eq!(
            rec(big_app_sample("Browser", Some((true, url())), None)),
            None
        );
        // a blank private tab (no page yet): Rust sees no URL, still nothing recorded
        assert_eq!(
            rec(big_app_sample("Browser", Some((true, None)), None)),
            None
        );
        assert_eq!(
            rec(big_app_sample("Browser", Some((false, url())), None)),
            Some(("big-app · Browser".into(), Some("instagram.com".into())))
        );
        assert_eq!(
            rec(big_app_sample("Browser", None, None)),
            Some(("big-app · Browser".into(), None))
        );
    }

    #[test]
    fn big_app_code_reports_folder_name_only() {
        let p = project_name(std::path::Path::new("/Users/x/coding_projects/big-app"));
        assert_eq!(p.as_deref(), Some("big-app"));
        assert_eq!(
            rec(big_app_sample("Code", None, p)),
            Some(("big-app · Code".into(), Some("big-app".into())))
        );
        assert_eq!(
            rec(big_app_sample("Code", None, None)),
            Some(("big-app · Code".into(), None))
        );
        assert_eq!(project_name(std::path::Path::new("/")), None);
        assert_eq!(project_name(std::path::Path::new("")), None);
        assert!(
            !project_name(std::path::Path::new("/a/b/"))
                .unwrap()
                .contains('/')
        );
    }

    #[test]
    fn big_app_other_workspaces_ignore_site_and_project() {
        assert_eq!(
            rec(big_app_sample(
                "Today",
                Some((false, Some("https://x.com".into()))),
                Some("p".into())
            )),
            Some(("big-app · Today".into(), None))
        );
    }
}
