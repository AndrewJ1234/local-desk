//! News headlines from public RSS/Atom feeds (spec 2026-11-15 today dashboard §3). Privacy-critical:
//! network code. A request is a plain GET with no cookies and no account: either a fixed feed address,
//! or the Yahoo per-ticker feed whose only variable is a checked ticker symbol (`check_ticker`).
use chrono::DateTime;
use quick_xml::events::{BytesStart, Event};
use quick_xml::Reader;
use quick_xml::XmlVersion;
use serde::Serialize;
use std::collections::HashMap;
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::State;

const MAX_BODY: u64 = 2 << 20;
const CACHE: Duration = Duration::from_secs(30 * 60);
const PER_GROUP: usize = 5; // spec §3: five newest per group
const TICKER_CACHE: Duration = Duration::from_secs(15 * 60);
const PER_TICKER: usize = 3;
/// Kept per ticker in the cache; the summary model reads up to this many titles.
const PER_SUMMARY: usize = 8;
const MAX_TICKERS: usize = 30;

/// (group, source, feed address)
pub const FEEDS: &[(&str, &str, &str)] = &[
    (
        "markets",
        "CNBC",
        "https://www.cnbc.com/id/20409666/device/rss/rss.html",
    ),
    (
        "markets",
        "MarketWatch",
        "https://feeds.content.dowjones.io/public/rss/mw_topstories",
    ),
    (
        "tech",
        "The Verge",
        "https://www.theverge.com/rss/index.xml",
    ),
    (
        "tech",
        "Ars Technica",
        "https://feeds.arstechnica.com/arstechnica/index",
    ),
    ("tech", "Hacker News", "https://news.ycombinator.com/rss"),
    (
        "finance",
        "CNBC",
        "https://www.cnbc.com/id/10000664/device/rss/rss.html",
    ),
    (
        "finance",
        "NerdWallet",
        "https://www.nerdwallet.com/blog/feed/",
    ),
    (
        "world",
        "BBC",
        "https://feeds.bbci.co.uk/news/world/rss.xml",
    ),
    ("world", "NPR", "https://feeds.npr.org/1004/rss.xml"),
    (
        "science",
        "ScienceDaily",
        "https://www.sciencedaily.com/rss/top.xml",
    ),
    (
        "science",
        "Ars Technica",
        "https://feeds.arstechnica.com/arstechnica/science",
    ),
    (
        "ai",
        "The Verge",
        "https://www.theverge.com/rss/ai-artificial-intelligence/index.xml",
    ),
    ("ai", "Ars Technica", "https://arstechnica.com/ai/feed/"),
];

/// News groups the UI may ask for (the Today tabs).
pub const GROUPS: &[&str] = &["markets", "tech", "finance", "world", "science", "ai"];

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Headline {
    pub title: String,
    pub link: String,
    pub source: String,
    /// Unix seconds.
    pub published: Option<i64>,
}

/// Last answer per group, kept in memory only (public data, never saved).
#[derive(Default)]
pub struct NewsState {
    groups: Mutex<HashMap<String, (Instant, Vec<Headline>)>>,
    tickers: Mutex<HashMap<String, (Instant, Vec<Headline>)>>,
}

#[derive(Clone, Copy, PartialEq)]
enum Field {
    Title,
    Link,
    Pub,
    Updated,
}

fn http_link(s: &str) -> bool {
    matches!(s.split_once("://"), Some(("http" | "https", _)))
}

/// RSS `item` and Atom `entry`. Items with an empty title or a non-http(s) link are dropped.
pub fn parse_feed(xml: &str, source: &str) -> Vec<Headline> {
    let mut reader = Reader::from_str(xml);
    let mut out = vec![];
    let mut inside = false;
    let mut field: Option<Field> = None;
    let (mut title, mut link, mut text) = (String::new(), String::new(), String::new());
    let (mut published, mut updated): (Option<i64>, Option<i64>) = (None, None);
    let atom_link = |e: &BytesStart, link: &mut String| {
        let attr = |k: &str| {
            e.try_get_attribute(k)
                .ok()
                .flatten()
                .and_then(|a| a.normalized_value(XmlVersion::Implicit1_0).ok())
                .map(|v| v.into_owned())
        };
        let rel = attr("rel");
        if let Some(h) = attr("href") {
            if (rel.is_none() || rel.as_deref() == Some("alternate")) && link.is_empty() {
                *link = h;
            }
            return true;
        }
        false
    };
    while let Ok(ev) = reader.read_event() {
        match ev {
            Event::Eof => break,
            Event::Start(e) | Event::Empty(e) => match e.local_name().as_ref() {
                "item" | "entry" => {
                    inside = true;
                    (title, link) = Default::default();
                    (published, updated) = (None, None);
                }
                "title" if inside => (field, text) = (Some(Field::Title), String::new()),
                "link" if inside => {
                    if !atom_link(&e, &mut link) {
                        (field, text) = (Some(Field::Link), String::new());
                    }
                }
                "pubDate" if inside => (field, text) = (Some(Field::Pub), String::new()),
                "published" if inside => (field, text) = (Some(Field::Pub), String::new()),
                "updated" if inside => (field, text) = (Some(Field::Updated), String::new()),
                _ => {}
            },
            Event::Text(t) if field.is_some() => text.push_str(&t.xml10_content()),
            Event::CData(t) if field.is_some() => text.push_str(&t.xml10_content()),
            Event::GeneralRef(r) if field.is_some() => {
                match (r.resolve_char_ref(), r.xml10_content().as_ref()) {
                    (Ok(Some(c)), _) => text.push(c),
                    (_, "amp") => text.push('&'),
                    (_, "lt") => text.push('<'),
                    (_, "gt") => text.push('>'),
                    (_, "quot") => text.push('"'),
                    (_, "apos") => text.push('\''),
                    _ => {}
                }
            }
            Event::End(e) => {
                let name = e.local_name();
                match (field.take(), name.as_ref()) {
                    (Some(Field::Title), _) => {
                        // Some feeds escape twice ("&amp;#038;"): decode the leftover once more.
                        let t = text.trim();
                        title = quick_xml::escape::unescape(t)
                            .map(|c| c.into_owned())
                            .unwrap_or_else(|_| t.to_string());
                    }
                    (Some(Field::Link), _) => link = text.trim().to_string(),
                    (Some(Field::Pub), "pubDate") => {
                        published = DateTime::parse_from_rfc2822(text.trim())
                            .ok()
                            .map(|d| d.timestamp())
                    }
                    (Some(Field::Pub), _) => {
                        published = DateTime::parse_from_rfc3339(text.trim())
                            .ok()
                            .map(|d| d.timestamp())
                    }
                    (Some(Field::Updated), _) => {
                        updated = DateTime::parse_from_rfc3339(text.trim())
                            .ok()
                            .map(|d| d.timestamp())
                    }
                    _ => {}
                }
                if inside && matches!(name.as_ref(), "item" | "entry") {
                    inside = false;
                    if !title.is_empty() && http_link(&link) {
                        out.push(Headline {
                            title: std::mem::take(&mut title),
                            link: std::mem::take(&mut link),
                            source: source.to_string(),
                            published: published.or(updated),
                        });
                    }
                }
            }
            _ => {}
        }
    }
    out
}

/// Newest first, undated last, at most `n`.
pub fn merge(lists: Vec<Vec<Headline>>, n: usize) -> Vec<Headline> {
    let mut all: Vec<Headline> = lists.into_iter().flatten().collect();
    all.sort_by_key(|h| std::cmp::Reverse(h.published)); // None sorts below every Some
    all.truncate(n);
    all
}

fn feeds_for(
    group: &str,
) -> Result<Vec<&'static (&'static str, &'static str, &'static str)>, String> {
    if !GROUPS.contains(&group) {
        return Err("unknown news group".into());
    }
    Ok(FEEDS.iter().filter(|f| f.0 == group).collect())
}

/// Blocking GET; call off the main thread. No redirects, so the host stays fixed.
fn get(url: &str) -> Result<String, String> {
    let agent: ureq::Agent = ureq::Agent::config_builder()
        .max_redirects(0)
        .timeout_global(Some(Duration::from_secs(10)))
        .user_agent("big-app")
        .build()
        .into();
    agent
        .get(url)
        .call()
        .map_err(|e| format!("news: {e}"))?
        .into_body()
        .into_with_config()
        .limit(MAX_BODY)
        .read_to_string()
        .map_err(|e| format!("news: {e}"))
}

#[tauri::command(async)]
pub fn today_news(group: String, state: State<'_, NewsState>) -> Result<Vec<Headline>, String> {
    let feeds = feeds_for(&group)?;
    let cached = state
        .groups
        .lock()
        .map_err(|e| e.to_string())?
        .get(&group)
        .cloned();
    if let Some((at, h)) = &cached {
        if at.elapsed() < CACHE {
            return Ok(h.clone());
        }
    }
    let lists: Vec<Result<Vec<Headline>, String>> = std::thread::scope(|s| {
        let jobs: Vec<_> = feeds
            .iter()
            .map(|&&(_, source, url)| s.spawn(move || get(url).map(|b| parse_feed(&b, source))))
            .collect();
        jobs.into_iter()
            .map(|j| {
                j.join()
                    .unwrap_or_else(|_| Err("news: feed thread failed".into()))
            })
            .collect()
    });
    let mut ok = lists.into_iter().filter_map(Result::ok).peekable();
    if ok.peek().is_none() {
        return cached
            .map(|(_, h)| h)
            .ok_or_else(|| "news: no feed answered".to_string());
    }
    let fresh = merge(ok.collect(), PER_GROUP);
    state
        .groups
        .lock()
        .map_err(|e| e.to_string())?
        .insert(group, (Instant::now(), fresh.clone()));
    Ok(fresh)
}

/// Upper-case ticker of 1-10 chars from `A-Z 0-9 . - ^ =`; anything else is refused.
pub fn check_ticker(t: &str) -> Option<String> {
    let t = t.trim().to_ascii_uppercase();
    let ok = (1..=10).contains(&t.len())
        && t.chars()
            .all(|c| c.is_ascii_uppercase() || c.is_ascii_digit() || ".-^=".contains(c));
    ok.then_some(t)
}

/// Only for a ticker that passed `check_ticker`. `^` and `=` are percent-encoded.
pub fn ticker_url(t: &str) -> String {
    let t = t.replace('^', "%5E").replace('=', "%3D");
    format!("https://feeds.finance.yahoo.com/rss/2.0/headline?s={t}&region=US&lang=en-US")
}

/// Link host without `www.`; empty when there is none.
fn site_of(link: &str) -> String {
    let rest = link.split_once("://").map_or(link, |x| x.1);
    let host = rest.split(['/', '?', '#']).next().unwrap_or("");
    let host = host.rsplit('@').next().unwrap_or(host);
    let host = host.split(':').next().unwrap_or(host);
    host.strip_prefix("www.").unwrap_or(host).to_string()
}

/// Feed text to the headlines of one ticker: newest first, at most `PER_SUMMARY`,
/// `source` = site label of each link.
fn ticker_headlines(xml: &str) -> Vec<Headline> {
    let mut v = parse_feed(xml, "");
    for h in &mut v {
        h.source = site_of(&h.link);
    }
    merge(vec![v], PER_SUMMARY)
}

#[tauri::command(async)]
pub fn ticker_news(
    tickers: Vec<String>,
    state: State<'_, NewsState>,
) -> Result<HashMap<String, Vec<Headline>>, String> {
    let mut lists = ticker_lists(&state, &tickers)?;
    for h in lists.values_mut() {
        h.truncate(PER_TICKER);
    }
    Ok(lists)
}

/// Up to `PER_SUMMARY` newest headlines per checked ticker, from the 15-minute cache or the feed.
/// A failed feed gives an empty list. Also used by the summary module.
pub fn ticker_lists(
    state: &NewsState,
    tickers: &[String],
) -> Result<HashMap<String, Vec<Headline>>, String> {
    let mut valid: Vec<String> = tickers
        .iter()
        .take(MAX_TICKERS)
        .filter_map(|t| check_ticker(t))
        .collect();
    valid.sort();
    valid.dedup();
    let mut out = HashMap::new();
    let mut todo = vec![];
    {
        let cache = state.tickers.lock().map_err(|e| e.to_string())?;
        for t in valid {
            match cache.get(&t) {
                Some((at, h)) if at.elapsed() < TICKER_CACHE => {
                    out.insert(t, h.clone());
                }
                _ => todo.push(t),
            }
        }
    }
    let fetched: Vec<(String, Result<Vec<Headline>, String>)> = std::thread::scope(|s| {
        let jobs: Vec<_> = todo
            .into_iter()
            .map(|t| {
                s.spawn(move || {
                    let h = get(&ticker_url(&t)).map(|b| ticker_headlines(&b));
                    (t, h)
                })
            })
            .collect();
        jobs.into_iter().filter_map(|j| j.join().ok()).collect()
    });
    let mut cache = state.tickers.lock().map_err(|e| e.to_string())?;
    for (t, h) in fetched {
        // A feed that answered is cached, even with no items; a failed fetch is not, so the next call retries.
        match h {
            Ok(h) => {
                cache.insert(t.clone(), (Instant::now(), h.clone()));
                out.insert(t, h);
            }
            Err(_) => {
                out.insert(t, Vec::new());
            }
        }
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    // Sample links are plain http: the privacy test scans this file for secure URLs.
    const RSS: &str = r#"<?xml version="1.0"?><rss><channel><title>Feed</title>
      <item><title> First &amp; best &#x27;one&#x27; </title><link>http://a.test/1</link>
        <pubDate>Sun, 15 Nov 2026 12:00:00 GMT</pubDate></item>
      <item><title><![CDATA[Second]]></title><link>http://a.test/2</link>
        <pubDate>Sun, 15 Nov 2026 13:30:00 +0000</pubDate></item>
      <item><title>Script</title><link>javascript:alert(1)</link></item>
      <item><title>Relative</title><link>/story/3</link></item>
      <item><title>  </title><link>http://a.test/4</link></item>
    </channel></rss>"#;

    const ATOM: &str = r#"<feed xmlns="http://www.w3.org/2005/Atom"><title>Verge</title>
      <entry><title>Atom story</title>
        <link rel="alternate" type="text/html" href="http://v.test/a?x=1&amp;y=2"/>
        <published>2026-11-15T10:00:00-05:00</published><updated>2026-11-15T11:00:00-05:00</updated>
      </entry></feed>"#;

    fn h(title: &str, published: Option<i64>) -> Headline {
        Headline {
            title: title.into(),
            link: "http://x.test".into(),
            source: "s".into(),
            published,
        }
    }

    #[test]
    fn rss_items() {
        let v = parse_feed(RSS, "Src");
        assert_eq!(v.len(), 2); // javascript:, relative link and empty title dropped
        assert_eq!(v[0].title, "First & best 'one'");
        assert_eq!(v[0].link, "http://a.test/1");
        assert_eq!(v[0].source, "Src");
        assert_eq!(v[0].published, Some(1_794_744_000));
        assert_eq!(v[1].title, "Second");
        assert_eq!(v[1].published, Some(1_794_749_400));
    }

    #[test]
    fn double_escaped_title() {
        let xml = r#"<rss><channel><item><title>Snakes &amp;#038; Ladders</title><link>http://a.test/s</link></item></channel></rss>"#;
        assert_eq!(parse_feed(xml, "s")[0].title, "Snakes & Ladders");
    }

    #[test]
    fn atom_entry() {
        let v = parse_feed(ATOM, "The Verge");
        assert_eq!(v.len(), 1);
        assert_eq!(v[0].link, "http://v.test/a?x=1&y=2");
        assert_eq!(v[0].published, Some(1_794_754_800)); // `published`, not `updated`
    }

    #[test]
    fn merge_order_and_cap() {
        let a = vec![h("old", Some(1)), h("none", None), h("new", Some(9))];
        let b = vec![h("mid", Some(5)), h("n2", Some(6)), h("n3", Some(7))];
        let m = merge(vec![a, b], 5);
        let t: Vec<&str> = m.iter().map(|x| x.title.as_str()).collect();
        assert_eq!(t, ["new", "n3", "n2", "mid", "old"]);
        let m = merge(vec![vec![h("none", None), h("d", Some(1))]], 5);
        assert_eq!(m[1].title, "none");
    }

    #[test]
    fn groups() {
        assert_eq!(feeds_for("markets").unwrap().len(), 2);
        assert_eq!(feeds_for("tech").unwrap().len(), 3);
        for g in ["finance", "world", "science", "ai"] {
            assert_eq!(feeds_for(g).unwrap().len(), 2, "{g}");
        }
        assert!(feeds_for("sports").is_err());
        // Every feed belongs to a known group, so none is unreachable.
        assert!(FEEDS.iter().all(|f| GROUPS.contains(&f.0)));
    }

    #[test]
    fn rss_date_with_us_zone_name() {
        // ScienceDaily writes "EST" instead of an offset.
        let xml = r#"<rss><channel><item><title>Voyager</title><link>http://example.com/v</link>
            <pubDate>Fri, 20 Nov 2026 21:24:22 EST</pubDate></item></channel></rss>"#;
        let h = parse_feed(xml, "ScienceDaily");
        assert_eq!(h[0].published, Some(1795227862));
    }

    // Trimmed real Yahoo feed (AAPL). Links are plain http: the privacy test scans this file.
    const YAHOO: &str = r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<rss version="2.0"><channel><description>Latest Financial News for AAPL</description>
<item><link>http://finance.yahoo.com/video/corning-ceo-010013740.html?.tsrc=rss</link>
<pubDate>Thu, 19 Nov 2026 01:00:13 +0000</pubDate>
<title>Corning CEO on working with Steve Jobs</title></item>
<item><link>http://www.fool.com/investing/2026/11/18/alphabet-vs-apple/?.tsrc=rss</link>
<pubDate>Wed, 18 Nov 2026 23:45:02 +0000</pubDate>
<title>Alphabet vs. Apple: Which Warren Buffett Stock Is the Better Buy?</title></item>
<item><link>http://www.barchart.com/story/news/8900400/apple-stock?.tsrc=rss</link>
<pubDate>Wed, 18 Nov 2026 16:43:47 +0000</pubDate>
<title>Apple Stock Shows Strength Now</title></item>
<item><link>http://finance.yahoo.com/old.html</link>
<pubDate>Tue, 17 Nov 2026 10:00:00 +0000</pubDate>
<title>Older</title></item>
</channel></rss>"#;

    #[test]
    fn ticker_check() {
        assert_eq!(check_ticker("AAPL").as_deref(), Some("AAPL"));
        assert_eq!(check_ticker("brk.b").as_deref(), Some("BRK.B"));
        assert_eq!(check_ticker("^GSPC").as_deref(), Some("^GSPC"));
        for bad in ["AAPL&x=1", "a b", "", "ABCDEFGHIJK", "A/B", "AAPL%26"] {
            assert_eq!(check_ticker(bad), None, "{bad}");
        }
    }

    #[test]
    fn ticker_address() {
        assert_eq!(
            ticker_url("AAPL"),
            "https://feeds.finance.yahoo.com/rss/2.0/headline?s=AAPL&region=US&lang=en-US"
        );
        assert!(ticker_url("^GSPC").contains("s=%5EGSPC&"));
        assert!(ticker_url("EURUSD=X").contains("s=EURUSD%3DX&"));
    }

    #[test]
    fn site_label() {
        assert_eq!(site_of("http://www.fool.com/a/b?x=1"), "fool.com");
        assert_eq!(site_of("http://finance.yahoo.com/x"), "finance.yahoo.com");
        assert_eq!(site_of("http://a.test:8080"), "a.test");
    }

    #[test]
    fn yahoo_feed() {
        let v = ticker_headlines(YAHOO);
        assert_eq!(v.len(), 4); // all four, newest first (up to PER_SUMMARY)
        assert_eq!(v[0].title, "Corning CEO on working with Steve Jobs");
        assert_eq!(v[0].source, "finance.yahoo.com");
        assert_eq!(v[0].published, Some(1_795_050_013));
        assert_eq!(v[1].source, "fool.com");
        assert_eq!(v[2].source, "barchart.com");
        assert!(ticker_headlines("not xml at all").is_empty());
    }
}
