//! Adblock Plus list -> WebKit content-blocker rules. Pure: no I/O, no network.
//!
//! Pattern mapping (WebKit regex subset: no `|`, `{}`, `\d`, `(?`):
//! - `||host...` -> `^[a-z]+://([^/]*\.)?host...` (host and subdomains)
//! - leading `|` -> `^`; trailing `|` -> `$`; other `|` -> rule skipped
//! - `*` -> `.*` (leading/trailing `*` dropped); `.` `+` `?` escaped with `\`
//! - `^` (separator) in the middle -> `[/:?=&]`. Right after a `||host` (end of pattern) ->
//!   `[/:?]` (WebKit normalises URLs, so a host is followed by `/`, `:` or `?`), so
//!   `||a.com^` does not match `a.com.evil.org`. Any other trailing `^` -> `([/:?=&].*)?$`
//!   (separator or end of URL); when followed by `|` it is just `$`.
//!   A mid-pattern `^` is narrower than ABP (ABP also allows end of URL): the safe direction.
//! - patterns with `( ) { } [ ] \`, whitespace or non-ASCII -> skipped
//! - `/regex/` -> skipped. Pattern is lowercased unless `$match-case`.
//!
//! Options: `third-party`/`~third-party` -> load-type; `script image stylesheet
//! xmlhttprequest subdocument media font popup` -> resource-type
//! (`subdocument`->document + `load-context: child-frame`, a separate rule when mixed with
//! other types; `stylesheet`->style-sheet, `xmlhttprequest`->raw; `ping`/`websocket` are
//! skipped because the WebKit target is not verified to accept those types); `domain=` -> if-domain or unless-domain (mixed -> skipped);
//! `important` is ignored; anything else -> skipped.
//!
//! Element hiding: `##sel` and `a.com,b.com##sel` only; generic selectors are batched
//! 1000 per `css-display-none` rule. A selector with any `#@#` exception (on any domain, in
//! either list) is left out of the generic batch; per-domain `##` rules are kept.
//! Procedural/scriptlet forms are skipped, as are selectors WebKit is likely to reject
//! (`:has(`, `:if(`, `[-ext-` ...).
//!
//! Output lists: every network list is `[its blocking rules..., ALL exception rules]`
//! (`ignore-previous-rules` only acts inside its own list); element hiding is in separate
//! lists, after the network ones.
use serde_json::{Value, json};
use std::collections::{BTreeMap, HashSet};

const SELECTORS_PER_RULE: usize = 1000;
const CHUNK: usize = 50_000;

type Stats = BTreeMap<&'static str, usize>;

fn skip(stats: &mut Stats, why: &'static str) {
    *stats.entry(why).or_default() += 1;
}

#[derive(Default)]
struct Parts {
    block: Vec<Value>,
    allow: Vec<Value>,
    hide: Vec<Value>,
    /// Generic `##` selectors, batched by `finish`.
    generic: Vec<String>,
    /// Selectors with a `#@#` exception (any domain): never hidden generically.
    unhide: HashSet<String>,
}

impl Parts {
    /// Batches the generic selectors into `hide`, minus those with an exception.
    fn finish(mut self, stats: &mut Stats) -> Parts {
        let generic = std::mem::take(&mut self.generic);
        let kept: Vec<String> = generic
            .into_iter()
            .filter(|sel| {
                let drop = self.unhide.contains(sel);
                if drop {
                    skip(stats, "cosmetic-generic-with-exception");
                }
                !drop
            })
            .collect();
        for batch in kept.chunks(SELECTORS_PER_RULE) {
            self.hide.push(json!({
                "trigger": {"url-filter": ".*"},
                "action": {"type": "css-display-none", "selector": batch.join(", ")}
            }));
        }
        self
    }
}

/// Rules in one flat order: blocking, exceptions, element hiding.
pub fn convert(list: &str) -> Vec<Value> {
    let mut stats = Stats::new();
    let p = convert_counted(list, &mut stats).finish(&mut stats);
    [p.block, p.allow, p.hide].concat()
}

fn convert_counted(list: &str, stats: &mut Stats) -> Parts {
    let (mut block, mut allow, mut hide, mut generic) = (vec![], vec![], vec![], vec![]);
    let mut unhide = HashSet::new();
    for line in list.lines() {
        let line = line.trim();
        if line.is_empty() || line.starts_with('!') || line.starts_with("[Adblock") {
            continue;
        }
        if let Some((pos, kind)) = cosmetic_marker(line) {
            if kind == "#@#" {
                unhide.insert(line[pos + 3..].to_string());
            } else if kind != "##" {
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
        for trigger in network(body, stats) {
            if exception {
                allow
                    .push(json!({"trigger": trigger, "action": {"type": "ignore-previous-rules"}}));
            } else {
                block.push(json!({"trigger": trigger, "action": {"type": "block"}}));
            }
        }
    }
    Parts {
        block,
        allow,
        hide,
        generic,
        unhide,
    }
}

/// Earliest cosmetic marker in the line, if any.
fn cosmetic_marker(line: &str) -> Option<(usize, &'static str)> {
    ["##", "#@#", "#?#", "#$#", "#%#", "#@?#", "#@$#", "#@%#"]
        .iter()
        .filter_map(|m| line.find(m).map(|p| (p, *m)))
        .min_by_key(|(p, m)| (*p, std::cmp::Reverse(m.len())))
}

fn cosmetic(domains: &str, sel: &str, stats: &mut Stats) -> Option<(Option<Vec<String>>, String)> {
    const PROCEDURAL: [&str; 15] = [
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
        ":watch-attr(",
        "[-ext-",
        ":if(",
    ];
    // WebKit may reject these; one bad selector fails a whole list, so drop them.
    if sel.contains(":has(") || sel.contains(":if-not(") {
        skip(stats, "cosmetic-webkit-risky-selector");
        return None;
    }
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

/// One ABP rule -> its triggers (two when `subdocument` is mixed with other types).
fn network(body: &str, stats: &mut Stats) -> Vec<Value> {
    let (pat, opts) = match body.rfind('$') {
        Some(i) => (&body[..i], &body[i + 1..]),
        None => (body, ""),
    };
    if pat.len() > 1 && pat.starts_with('/') && pat.ends_with('/') {
        skip(stats, "regex");
        return vec![];
    }
    let mut trigger = serde_json::Map::new();
    let mut types: Vec<&str> = vec![];
    let mut sub = false;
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
            "subdocument" => sub = true,
            "xmlhttprequest" => types.push("raw"),
            _ => match o.strip_prefix("domain=") {
                Some(list) => {
                    for d in list.split('|') {
                        let (neg, h) = d.strip_prefix('~').map_or((false, d), |h| (true, h));
                        match domain_entry(h) {
                            Some(e) if neg => exc.push(e),
                            Some(e) => inc.push(e),
                            None => {
                                skip(stats, "bad-domain");
                                return vec![];
                            }
                        }
                    }
                }
                None => {
                    skip(stats, "unsupported-option");
                    return vec![];
                }
            },
        }
    }
    if !inc.is_empty() && !exc.is_empty() {
        skip(stats, "mixed-or-negated-domains");
        return vec![];
    }
    let Some(filter) = url_filter(pat, case, stats) else {
        return vec![];
    };
    trigger.insert("url-filter".into(), json!(filter));
    if case {
        trigger.insert("url-filter-is-case-sensitive".into(), json!(true));
    }
    types.dedup();
    if !inc.is_empty() {
        trigger.insert("if-domain".into(), json!(inc));
    }
    if !exc.is_empty() {
        trigger.insert("unless-domain".into(), json!(exc));
    }
    let mut out = vec![];
    if !types.is_empty() || !sub {
        let mut t = trigger.clone();
        if !types.is_empty() {
            t.insert("resource-type".into(), json!(types));
        }
        out.push(Value::Object(t));
    }
    if sub {
        trigger.insert("resource-type".into(), json!(["document"]));
        trigger.insert("load-context".into(), json!(["child-frame"]));
        out.push(Value::Object(trigger));
    }
    out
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
    let (mut host_sep, mut sep_end) = (false, false);
    if p.ends_with('^') {
        p = &p[..p.len() - 1];
        host_sep =
            out.starts_with("^[a-z]") && !anchored_end && !p.contains(['/', '?', '*', '^', ':']);
        sep_end = !host_sep && !anchored_end;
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
    if host_sep {
        out.push_str("[/:?]");
    }
    if sep_end {
        out.push_str("([/:?=&].*)?$");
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

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Kind {
    Network,
    Cosmetic,
}

fn bundled_counted(stats: &mut Stats) -> Parts {
    let mut all = convert_counted(include_str!("../../../adblock/easylist.txt"), stats);
    let p = convert_counted(include_str!("../../../adblock/easyprivacy.txt"), stats);
    all.block.extend(p.block);
    all.allow.extend(p.allow);
    all.hide.extend(p.hide);
    all.generic.extend(p.generic);
    all.unhide.extend(p.unhide);
    all.finish(stats)
}

/// Network lists first (each ends with all exceptions), then element-hiding lists.
fn assemble(p: Parts, max: usize) -> Vec<(Kind, String)> {
    let too_many = p.allow.len() >= max;
    debug_assert!(!too_many, "exceptions fill a whole list");
    if too_many {
        eprintln!("adblock: exceptions fill a whole list; network lists skipped");
    }
    let per = max.saturating_sub(p.allow.len()).max(1);
    let mut out: Vec<(Kind, String)> = p
        .block
        .chunks(per)
        .filter(|_| !too_many)
        .map(|c| {
            (
                Kind::Network,
                Value::Array([c, &p.allow].concat()).to_string(),
            )
        })
        .collect();
    out.extend(
        chunks(&p.hide, max)
            .into_iter()
            .map(|c| (Kind::Cosmetic, c)),
    );
    out
}

/// Order: network chunks, then cosmetic chunks.
pub fn bundled() -> Vec<(Kind, String)> {
    assemble(bundled_counted(&mut Stats::new()), CHUNK)
}

/// FNV-1a 64 over `parts`, as 16 hex digits.
fn fnv(parts: &[&str]) -> String {
    let h = parts
        .iter()
        .flat_map(|p| p.bytes())
        .fold(0xcbf29ce484222325u64, |h, b| {
            (h ^ b as u64).wrapping_mul(0x100000001b3)
        });
    format!("{h:016x}")
}

/// Hash of both lists and of this converter's source: it changes whenever `bundled()` can
/// change, so stored WebKit lists are reused without converting (and no hand-bumped version).
pub fn bundle_hash() -> String {
    fnv(&[
        include_str!("../../../adblock/easylist.txt"),
        include_str!("../../../adblock/easyprivacy.txt"),
        include_str!("convert.rs"),
    ])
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
            "^[a-z]+://([^/]*\\.)?ads\\.example\\.com[/:?]"
        );
        let r = one("||a.com^").unwrap();
        let f = r["trigger"]["url-filter"].as_str().unwrap();
        assert!(f.ends_with("a\\.com[/:?]"), "{f}");
        check_filter(f);
        assert_eq!(r["action"]["type"], "block");
    }

    #[test]
    fn options() {
        let r = one("/ads/banner$third-party,script,image").unwrap();
        assert_eq!(r["trigger"]["load-type"], json!(["third-party"]));
        assert_eq!(r["trigger"]["resource-type"], json!(["script", "image"]));
        assert_eq!(r["trigger"]["url-filter"], "/ads/banner");
        let r = one("foo$~third-party,stylesheet,xmlhttprequest").unwrap();
        assert_eq!(r["trigger"]["load-type"], json!(["first-party"]));
        assert_eq!(r["trigger"]["resource-type"], json!(["style-sheet", "raw"]));
    }

    #[test]
    fn subdocument_only_applies_to_child_frames() {
        let r = one("/ads/300.$subdocument").unwrap();
        assert_eq!(r["trigger"]["resource-type"], json!(["document"]));
        assert_eq!(r["trigger"]["load-context"], json!(["child-frame"]));
        let r = convert("/x$image,subdocument,third-party");
        assert_eq!(r.len(), 2);
        assert_eq!(r[0]["trigger"]["resource-type"], json!(["image"]));
        assert!(r[0]["trigger"].get("load-context").is_none());
        assert_eq!(r[1]["trigger"]["resource-type"], json!(["document"]));
        assert_eq!(r[1]["trigger"]["load-context"], json!(["child-frame"]));
        assert_eq!(r[1]["trigger"]["load-type"], json!(["third-party"]));
    }

    #[test]
    fn trailing_separator_matches_end_or_separator() {
        let f = one("/ads^").unwrap()["trigger"]["url-filter"]
            .as_str()
            .unwrap()
            .to_string();
        assert_eq!(f, "/ads([/:?=&].*)?$");
        check_filter(&f);
    }

    #[test]
    fn ping_and_websocket_are_skipped() {
        assert!(convert("||a.com^$ping").is_empty());
        assert!(convert("||a.com^$websocket").is_empty());
    }

    #[test]
    #[cfg(debug_assertions)]
    #[should_panic(expected = "exceptions")]
    fn too_many_exceptions_panic_in_debug() {
        let parts = Parts {
            block: vec![json!({})],
            allow: vec![json!({}); 5],
            ..Default::default()
        };
        assemble(parts, 5);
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
    fn hiding_exceptions_drop_generic_selectors() {
        let hidden = |r: &[Value]| -> Vec<String> {
            r.iter()
                .filter(|r| r["action"]["type"] == "css-display-none")
                .map(|r| r["action"]["selector"].as_str().unwrap().to_string())
                .collect()
        };
        assert!(hidden(&convert("##.x\na.com#@#.x")).is_empty());
        assert!(hidden(&convert("##.x\n#@#.x")).is_empty());
        assert_eq!(hidden(&convert("##.y")), [".y"]);
        assert_eq!(hidden(&convert("##.x\n##.y\na.com#@#.x")), [".y"]);
        // Per-domain hiding is kept even when the selector has an exception.
        let r = convert("b.com##.x\na.com#@#.x");
        assert_eq!(r.len(), 1);
        assert_eq!(r[0]["trigger"]["if-domain"], json!(["*b.com"]));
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
            "##div:has(.x)",
            "##a[-ext-has=x]",
            "##a:if(b)",
            "##a:if-not(b)",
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
        assert_eq!(fnv(&[]), "cbf29ce484222325");
        assert_eq!(fnv(&["a", "b"]), fnv(&["ab"]));
        assert_ne!(fnv(&["a"]), fnv(&["b"]));
        assert_eq!(bundle_hash().len(), 16);
    }

    #[test]
    fn network_chunks_repeat_exceptions() {
        let parts = Parts {
            block: vec![json!({"action": {"type": "block"}}); 120_000],
            allow: vec![json!({"action": {"type": "ignore-previous-rules"}}); 100],
            hide: vec![json!({"action": {"type": "css-display-none"}}); 3],
            ..Default::default()
        };
        let out = assemble(parts, 50_000);
        let net: Vec<_> = out.iter().filter(|(k, _)| *k == Kind::Network).collect();
        assert_eq!(net.len(), 3);
        for (_, c) in &net {
            let v: Vec<Value> = serde_json::from_str(c).unwrap();
            assert!(v.len() <= 50_000);
            assert!(
                v[v.len() - 100..]
                    .iter()
                    .all(|r| r["action"]["type"] == "ignore-previous-rules")
            );
            assert!(
                v[..v.len() - 100]
                    .iter()
                    .all(|r| r["action"]["type"] == "block")
            );
        }
        assert!(out[..3].iter().all(|(k, _)| *k == Kind::Network));
        assert_eq!(out.len(), 4);
        assert_eq!(out[3].0, Kind::Cosmetic);
    }

    #[test]
    fn bundled_lists_are_valid() {
        let mut stats = Stats::new();
        let parts = bundled_counted(&mut stats);
        let out = assemble(parts, CHUNK);
        let sizes: Vec<_> = out
            .iter()
            .map(|(k, c)| (*k, c.matches("\"trigger\"").count()))
            .collect();
        eprintln!("chunks={sizes:?} skipped={stats:?}");
        assert!(out.iter().any(|(k, _)| *k == Kind::Network));
        for (k, c) in &out {
            let v: Vec<Value> = serde_json::from_str(c).unwrap();
            assert!(v.len() <= CHUNK);
            for r in v {
                check_filter(r["trigger"]["url-filter"].as_str().unwrap());
                assert_eq!(
                    r["action"]["type"] == "css-display-none",
                    *k == Kind::Cosmetic
                );
            }
        }
        assert_eq!(bundled().len(), out.len());
    }
}
