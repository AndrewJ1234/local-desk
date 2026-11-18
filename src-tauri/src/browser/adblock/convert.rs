//! Adblock Plus list -> WebKit content-blocker rules. Pure: no I/O, no network.
//!
//! Pattern mapping (WebKit regex subset: no `|`, `{}`, `\d`, `(?`):
//! - `||host...` -> `^[a-z]+://([^/]*\.)?host...` (host and subdomains)
//! - leading `|` -> `^`; trailing `|` -> `$`; other `|` -> rule skipped
//! - `*` -> `.*` (leading/trailing `*` dropped); `.` `+` `?` escaped with `\`
//! - `^` (separator) in the middle -> `[/:?=&]`; at the end -> dropped (an optional
//!   atom at the end matches nothing), or `$` when followed by `|`.
//!   Approximation: `||ads.com^` also matches `ads.com.evil.org`.
//! - patterns with `( ) { } [ ] \`, whitespace or non-ASCII -> skipped
//! - `/regex/` -> skipped. Pattern is lowercased unless `$match-case`.
//!
//! Options: `third-party`/`~third-party` -> load-type; `script image stylesheet
//! xmlhttprequest subdocument media font popup ping websocket` -> resource-type
//! (`subdocument`->document, `stylesheet`->style-sheet, `xmlhttprequest`/`ping`/
//! `websocket`->raw); `domain=` -> if-domain or unless-domain (mixed -> skipped);
//! `important` is ignored; anything else -> skipped.
//!
//! Element hiding: `##sel` and `a.com,b.com##sel` only; generic selectors are batched
//! 1000 per `css-display-none` rule. Exceptions/procedural/scriptlet forms are skipped.
use serde_json::{Value, json};
use std::collections::BTreeMap;

const SELECTORS_PER_RULE: usize = 1000;
const CHUNK: usize = 50_000;

type Stats = BTreeMap<&'static str, usize>;

fn skip(stats: &mut Stats, why: &'static str) {
    *stats.entry(why).or_default() += 1;
}

pub fn convert(list: &str) -> Vec<Value> {
    convert_counted(list, &mut Stats::new())
}

fn convert_counted(list: &str, stats: &mut Stats) -> Vec<Value> {
    let (mut block, mut allow, mut hide, mut generic) = (vec![], vec![], vec![], vec![]);
    for line in list.lines() {
        let line = line.trim();
        if line.is_empty() || line.starts_with('!') || line.starts_with("[Adblock") {
            continue;
        }
        if let Some((pos, kind)) = cosmetic_marker(line) {
            if kind != "##" {
                skip(stats, "cosmetic-unsupported-form");
            } else if let Some((domains, sel)) = cosmetic(&line[..pos], &line[pos + 2..], stats) {
                match domains {
                    None => generic.push(sel),
                    Some(d) => hide.push(json!({
                        "trigger": {"url-filter": ".*", "if-domain": d},
                        "action": {"type": "css-display-none", "selector": sel}
                    })),
                }
            }
            continue;
        }
        let (exception, body) = match line.strip_prefix("@@") {
            Some(b) => (true, b),
            None => (false, line),
        };
        if let Some(trigger) = network(body, stats) {
            if exception {
                allow
                    .push(json!({"trigger": trigger, "action": {"type": "ignore-previous-rules"}}));
            } else {
                block.push(json!({"trigger": trigger, "action": {"type": "block"}}));
            }
        }
    }
    for batch in generic.chunks(SELECTORS_PER_RULE) {
        hide.push(json!({
            "trigger": {"url-filter": ".*"},
            "action": {"type": "css-display-none", "selector": batch.join(", ")}
        }));
    }
    block.extend(allow);
    block.extend(hide);
    block
}

/// Earliest cosmetic marker in the line, if any.
fn cosmetic_marker(line: &str) -> Option<(usize, &'static str)> {
    ["##", "#@#", "#?#", "#$#", "#%#", "#@?#", "#@$#", "#@%#"]
        .iter()
        .filter_map(|m| line.find(m).map(|p| (p, *m)))
        .min_by_key(|(p, m)| (*p, std::cmp::Reverse(m.len())))
}

fn cosmetic(domains: &str, sel: &str, stats: &mut Stats) -> Option<(Option<Vec<String>>, String)> {
    const PROCEDURAL: [&str; 12] = [
        "+js(",
        ":-abp-",
        ":has-text(",
        ":xpath(",
        ":matches-",
        ":upward(",
        ":remove(",
        ":style(",
        ":others(",
        ":nth-ancestor(",
        ":min-text-length(",
        ":contains(",
    ];
    let balanced = |o: char, c: char| sel.matches(o).count() == sel.matches(c).count();
    if sel.is_empty()
        || PROCEDURAL.iter().any(|p| sel.contains(p))
        || sel.contains(['{', '}'])
        || !balanced('(', ')')
        || !balanced('[', ']')
    {
        skip(stats, "cosmetic-unsupported-selector");
        return None;
    }
    if domains.is_empty() {
        return Some((None, sel.to_string()));
    }
    let mut out = vec![];
    for d in domains.split(',') {
        if d.starts_with('~') {
            skip(stats, "mixed-or-negated-domains");
            return None;
        }
        match domain_entry(d) {
            Some(d) => out.push(d),
            None => {
                skip(stats, "bad-domain");
                return None;
            }
        }
    }
    Some((Some(out), sel.to_string()))
}

/// `Example.COM` -> `*example.com`; None when it is not a plain host.
fn domain_entry(d: &str) -> Option<String> {
    let d = d.to_ascii_lowercase();
    let ok = !d.is_empty()
        && d.chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-')
        && !d.starts_with('.');
    ok.then(|| format!("*{d}"))
}

fn network(body: &str, stats: &mut Stats) -> Option<Value> {
    let (pat, opts) = match body.rfind('$') {
        Some(i) => (&body[..i], &body[i + 1..]),
        None => (body, ""),
    };
    if pat.len() > 1 && pat.starts_with('/') && pat.ends_with('/') {
        skip(stats, "regex");
        return None;
    }
    let mut trigger = serde_json::Map::new();
    let mut types: Vec<&str> = vec![];
    let (mut inc, mut exc) = (vec![], vec![]);
    let mut case = false;
    for o in opts.split(',').filter(|o| !o.is_empty()) {
        match o {
            "third-party" | "3p" => {
                trigger.insert("load-type".into(), json!(["third-party"]));
            }
            "~third-party" | "~3p" => {
                trigger.insert("load-type".into(), json!(["first-party"]));
            }
            "match-case" => case = true,
            "important" => {}
            "script" => types.push("script"),
            "image" => types.push("image"),
            "media" => types.push("media"),
            "font" => types.push("font"),
            "popup" => types.push("popup"),
            "stylesheet" => types.push("style-sheet"),
            "subdocument" => types.push("document"),
            "xmlhttprequest" | "ping" | "websocket" => types.push("raw"),
            _ => match o.strip_prefix("domain=") {
                Some(list) => {
                    for d in list.split('|') {
                        let (neg, h) = d.strip_prefix('~').map_or((false, d), |h| (true, h));
                        match domain_entry(h) {
                            Some(e) if neg => exc.push(e),
                            Some(e) => inc.push(e),
                            None => {
                                skip(stats, "bad-domain");
                                return None;
                            }
                        }
                    }
                }
                None => {
                    skip(stats, "unsupported-option");
                    return None;
                }
            },
        }
    }
    if !inc.is_empty() && !exc.is_empty() {
        skip(stats, "mixed-or-negated-domains");
        return None;
    }
    let filter = url_filter(pat, case, stats)?;
    trigger.insert("url-filter".into(), json!(filter));
    if case {
        trigger.insert("url-filter-is-case-sensitive".into(), json!(true));
    }
    if !types.is_empty() {
        types.dedup();
        trigger.insert("resource-type".into(), json!(types));
    }
    if !inc.is_empty() {
        trigger.insert("if-domain".into(), json!(inc));
    }
    if !exc.is_empty() {
        trigger.insert("unless-domain".into(), json!(exc));
    }
    Some(Value::Object(trigger))
}

fn url_filter(pat: &str, case: bool, stats: &mut Stats) -> Option<String> {
    let mut p = pat;
    let mut out = String::new();
    if let Some(rest) = p.strip_prefix("||") {
        out.push_str("^[a-z]+://([^/]*\\.)?");
        p = rest;
    } else if let Some(rest) = p.strip_prefix('|') {
        out.push('^');
        p = rest;
    }
    let anchored_end = p.ends_with('|');
    if anchored_end {
        p = &p[..p.len() - 1];
    }
    let had_sep_end = p.ends_with('^');
    if had_sep_end {
        p = &p[..p.len() - 1];
    }
    let mut p = p.to_string();
    if out.is_empty() {
        p = p.trim_start_matches('*').to_string();
    }
    let p = p.trim_end_matches('*');
    if p.is_empty() {
        skip(stats, "empty-pattern");
        return None;
    }
    if !p.is_ascii() || p.contains(|c: char| c.is_whitespace() || "(){}[]\\|".contains(c)) {
        skip(stats, "unsupported-pattern");
        return None;
    }
    let p = if case {
        p.to_string()
    } else {
        p.to_ascii_lowercase()
    };
    for c in p.chars() {
        match c {
            '*' => out.push_str(".*"),
            '^' => out.push_str("[/:?=&]"),
            '.' | '+' | '?' => {
                out.push('\\');
                out.push(c);
            }
            c => out.push(c),
        }
    }
    if anchored_end {
        out.push('$');
    }
    Some(out)
}

pub fn chunks(rules: &[Value], max: usize) -> Vec<String> {
    rules
        .chunks(max)
        .map(|c| Value::Array(c.to_vec()).to_string())
        .collect()
}

fn bundled_counted(stats: &mut Stats) -> Vec<Value> {
    let mut rules = convert_counted(include_str!("../../../adblock/easylist.txt"), stats);
    rules.extend(convert_counted(
        include_str!("../../../adblock/easyprivacy.txt"),
        stats,
    ));
    rules
}

pub fn bundled() -> Vec<String> {
    chunks(&bundled_counted(&mut Stats::new()), CHUNK)
}

/// `adblock-<n>-<16 hex of FNV-1a 64 of the chunk JSON>`: changes whenever the rules change.
pub fn list_id(n: usize, json: &str) -> String {
    let h = json.bytes().fold(0xcbf29ce484222325u64, |h, b| {
        (h ^ b as u64).wrapping_mul(0x100000001b3)
    });
    format!("adblock-{n}-{h:016x}")
}

/// Per-site "ads off" list: one ignore-previous-rules rule per host.
pub fn allow_list(hosts: &[String]) -> Option<String> {
    if hosts.is_empty() {
        return None;
    }
    let rules: Vec<Value> = hosts
        .iter()
        .map(|h| {
            json!({
                "trigger": {"url-filter": ".*", "if-domain": [format!("*{}", h.to_ascii_lowercase())]},
                "action": {"type": "ignore-previous-rules"}
            })
        })
        .collect();
    Some(Value::Array(rules).to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn one(line: &str) -> Option<Value> {
        let r = convert(line);
        assert!(r.len() <= 1, "{r:?}");
        r.into_iter().next()
    }

    /// WebKit-subset check: rejects forbidden constructs.
    fn check_filter(f: &str) {
        assert!(f.is_ascii() && !f.is_empty(), "{f}");
        assert!(
            !f.contains(['|', '{', '}']) && !f.contains("(?") && !f.contains("\\d"),
            "{f}"
        );
        let mut it = f.chars();
        while let Some(c) = it.next() {
            if c == '\\' {
                assert!(matches!(it.next(), Some('.' | '+' | '?')), "{f}");
            }
        }
        assert!(!f[1..].contains('^') || f.contains("[^"), "{f}");
    }

    #[test]
    fn domain_anchor() {
        let r = one("||ads.example.com^").unwrap();
        assert_eq!(
            r["trigger"]["url-filter"],
            "^[a-z]+://([^/]*\\.)?ads\\.example\\.com"
        );
        assert_eq!(r["action"]["type"], "block");
    }

    #[test]
    fn options() {
        let r = one("/ads/banner$third-party,script,image").unwrap();
        assert_eq!(r["trigger"]["load-type"], json!(["third-party"]));
        assert_eq!(r["trigger"]["resource-type"], json!(["script", "image"]));
        assert_eq!(r["trigger"]["url-filter"], "/ads/banner");
        let r = one("foo$~third-party,stylesheet,subdocument,xmlhttprequest").unwrap();
        assert_eq!(r["trigger"]["load-type"], json!(["first-party"]));
        assert_eq!(
            r["trigger"]["resource-type"],
            json!(["style-sheet", "document", "raw"])
        );
    }

    #[test]
    fn domains() {
        let r = one("foo$domain=A.com|b.com").unwrap();
        assert_eq!(r["trigger"]["if-domain"], json!(["*a.com", "*b.com"]));
        let r = one("foo$domain=~a.com").unwrap();
        assert_eq!(r["trigger"]["unless-domain"], json!(["*a.com"]));
        assert!(one("foo$domain=a.com|~b.com").is_none());
    }

    #[test]
    fn anchors_and_wildcards() {
        let r = one("|https://x.com/a*b^c|").unwrap();
        assert_eq!(r["trigger"]["url-filter"], "^https://x\\.com/a.*b[/:?=&]c$");
        assert_eq!(
            one("/ad.js^|").unwrap()["trigger"]["url-filter"],
            "/ad\\.js$"
        );
        assert_eq!(one("*/ad/*").unwrap()["trigger"]["url-filter"], "/ad/");
        assert_eq!(
            one("AdS$match-case").unwrap()["trigger"]["url-filter-is-case-sensitive"],
            true
        );
    }

    #[test]
    fn exceptions_come_after_blocks() {
        let r = convert("@@||good.com^\n||bad.com^\n##.x");
        assert_eq!(r[0]["action"]["type"], "block");
        assert_eq!(r[1]["action"]["type"], "ignore-previous-rules");
        assert_eq!(r[2]["action"]["type"], "css-display-none");
    }

    #[test]
    fn element_hiding() {
        let r = one("##.ad-banner").unwrap();
        assert_eq!(r["trigger"]["url-filter"], ".*");
        assert_eq!(r["action"]["selector"], ".ad-banner");
        let r = one("a.com,B.com##.x").unwrap();
        assert_eq!(r["trigger"]["if-domain"], json!(["*a.com", "*b.com"]));
        let many: String = (0..2001).map(|i| format!("##.a{i}\n")).collect();
        assert_eq!(convert(&many).len(), 3);
    }

    #[test]
    fn skipped_lines() {
        for l in [
            "! comment",
            "[Adblock Plus 2.0]",
            "/ads\\d+/",
            "||a.com^$redirect=noop.js",
            "||a.com^$csp=x",
            "a.com#?#div",
            "a.com#@#.x",
            "||a.com^$removeparam=x",
            "||a.com^$rewrite=x",
            "||a.com^$weird",
            "$script",
            "*",
            "||",
            "a.com##div:has-text(x)",
            "a.com##+js(aopr, x)",
            "foo$domain=a.com|~b.com",
        ] {
            assert!(convert(l).is_empty(), "{l}");
        }
    }

    #[test]
    fn chunking_and_ids() {
        let rules = vec![json!({}); 120_001];
        assert_eq!(chunks(&rules, 50_000).len(), 3);
        assert_eq!(list_id(0, ""), "adblock-0-cbf29ce484222325");
        assert_ne!(list_id(0, "a"), list_id(0, "b"));
    }

    #[test]
    fn allow_list_rules() {
        assert!(allow_list(&[]).is_none());
        let v: Value = serde_json::from_str(&allow_list(&["Example.com".into()]).unwrap()).unwrap();
        assert_eq!(v[0]["trigger"]["if-domain"], json!(["*example.com"]));
        assert_eq!(v[0]["action"]["type"], "ignore-previous-rules");
    }

    #[test]
    fn bundled_lists_are_valid() {
        let mut stats = Stats::new();
        let rules = bundled_counted(&mut stats);
        let chunks = chunks(&rules, CHUNK);
        eprintln!(
            "rules={} chunks={} skipped={stats:?}",
            rules.len(),
            chunks.len()
        );
        assert!(!chunks.is_empty());
        for c in &chunks {
            let v: Vec<Value> = serde_json::from_str(c).unwrap();
            assert!(v.len() <= CHUNK);
            for r in v {
                check_filter(r["trigger"]["url-filter"].as_str().unwrap());
            }
        }
        assert_eq!(bundled().len(), chunks.len());
    }
}
