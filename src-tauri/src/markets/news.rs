//! News headlines from public RSS/Atom feeds (spec 2026-11-15 today dashboard §3). Privacy-critical:
//! network code. A request is a plain GET of a fixed feed address: no query, no cookies, no account.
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
];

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
    if !matches!(group, "markets" | "tech") {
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
        assert!(feeds_for("sports").is_err());
    }
}
