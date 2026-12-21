//! Known malware and scam (phishing) sites: bundled domain lists, checked on this Mac. No
//! network, ever: the lists are compiled in and refreshed only by a new app release.
use serde::Serialize;
use std::collections::{BTreeSet, HashSet};
use std::sync::{LazyLock, Mutex};

#[derive(Serialize, Clone, Copy, Debug, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Threat {
    Malware,
    Phishing,
}

const MALWARE: &str = include_str!("../../safety/urlhaus-filter-domains.txt");
const PHISHING: &str = include_str!("../../safety/phishing-filter-domains.txt");

static LISTS: LazyLock<(HashSet<&'static str>, HashSet<&'static str>)> =
    LazyLock::new(|| (parse(MALWARE), parse(PHISHING)));

/// Hosts the owner chose to open anyway, this session only (never stored).
static ALLOWED: Mutex<BTreeSet<String>> = Mutex::new(BTreeSet::new());

/// One domain per line; `#` comments and blank lines skipped. The lists are lowercase.
fn parse(list: &'static str) -> HashSet<&'static str> {
    list.lines()
        .map(str::trim)
        .filter(|l| !l.is_empty() && !l.starts_with('#'))
        .collect()
}

/// The host and each parent domain with a dot left in it: `a.b.evil.com`, `b.evil.com`,
/// `evil.com` — never a bare top-level domain.
fn candidates(host: &str) -> impl Iterator<Item = &str> {
    std::iter::successors(Some(host), |h| h.split_once('.').map(|(_, rest)| rest))
        .filter(|h| h.contains('.'))
}

fn threat_in(
    host: &str,
    malware: &HashSet<&str>,
    phishing: &HashSet<&str>,
    allowed: &BTreeSet<String>,
) -> Option<Threat> {
    let host = host.trim_end_matches('.').to_lowercase();
    if host.is_empty() {
        return None;
    }
    for c in candidates(&host) {
        if allowed.contains(c) {
            return None;
        }
        if malware.contains(c) {
            return Some(Threat::Malware);
        }
        if phishing.contains(c) {
            return Some(Threat::Phishing);
        }
    }
    None
}

/// Whether `host` (or a domain above it) is a known bad site the owner has not allowed.
pub fn threat(host: &str) -> Option<Threat> {
    let allowed = ALLOWED.lock().unwrap_or_else(|e| e.into_inner());
    threat_in(host, &LISTS.0, &LISTS.1, &allowed)
}

/// Opens `host` anyway until the app quits, with the rest of the listed site: allowing
/// `www.evil.com` when `evil.com` is listed allows `cdn.evil.com` too.
pub fn allow(host: &str) {
    let host = host.trim_end_matches('.').to_lowercase();
    let site = listed_site(&host, &LISTS.0, &LISTS.1)
        .unwrap_or(&host)
        .to_string();
    ALLOWED
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .insert(site);
}

/// The list entry `host` matches: the host itself or a domain above it.
fn listed_site<'a>(
    host: &'a str,
    malware: &HashSet<&str>,
    phishing: &HashSet<&str>,
) -> Option<&'a str> {
    candidates(host).find(|c| malware.contains(c) || phishing.contains(c))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sets() -> (HashSet<&'static str>, HashSet<&'static str>) {
        (
            parse("# Title: x\n\nevil.com\nbad.example.org\n"),
            parse("phish.net\n"),
        )
    }

    #[test]
    fn parse_skips_comments_and_blanks() {
        let (m, _) = sets();
        assert_eq!(m.len(), 2);
        assert!(!m.iter().any(|d| d.starts_with('#') || d.is_empty()));
    }

    #[test]
    fn host_and_subdomains_match_but_not_the_tld_or_others() {
        let (m, p) = sets();
        let none = BTreeSet::new();
        assert_eq!(threat_in("evil.com", &m, &p, &none), Some(Threat::Malware));
        assert_eq!(
            threat_in("A.b.EVIL.com.", &m, &p, &none),
            Some(Threat::Malware)
        );
        assert_eq!(
            threat_in("login.phish.net", &m, &p, &none),
            Some(Threat::Phishing)
        );
        assert_eq!(threat_in("example.org", &m, &p, &none), None);
        assert_eq!(threat_in("notevil.com", &m, &p, &none), None);
        assert_eq!(threat_in("com", &m, &p, &none), None);
        assert_eq!(threat_in("", &m, &p, &none), None);
    }

    #[test]
    fn allowed_host_passes() {
        let (m, p) = sets();
        let allowed = BTreeSet::from(["evil.com".to_string()]);
        assert_eq!(threat_in("evil.com", &m, &p, &allowed), None);
        assert_eq!(threat_in("cdn.evil.com", &m, &p, &allowed), None);
        assert_eq!(listed_site("www.evil.com", &m, &p), Some("evil.com"));
        assert_eq!(listed_site("example.org", &m, &p), None);
    }

    #[test]
    fn bundled_lists_load_and_a_known_entry_matches() {
        let (m, p) = &*LISTS;
        assert!(m.len() > 1000 && p.len() > 1000);
        fn first(s: &'static str) -> &'static str {
            s.lines()
                .find(|l| !l.starts_with('#') && !l.is_empty())
                .unwrap()
        }
        assert_eq!(threat(first(MALWARE)), Some(Threat::Malware));
    }
}
