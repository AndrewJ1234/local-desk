//! Read-only questions to the note index: search, connections, the map, timelines.
use crate::index::db::{Index, IndexError};
use crate::index::parse;
use crate::index::thoughts::Kind;
use chrono::{Local, NaiveDate, NaiveTime, TimeZone};
use serde::Serialize;
use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::Path;

#[derive(Debug, PartialEq, Default)]
pub struct ParsedQuery {
    pub words: Vec<String>,
    pub tags: Vec<String>,
    pub links: Vec<String>,
}

#[derive(Debug, Serialize, Clone, PartialEq)]
pub struct Hit {
    pub path: String,
    pub line: u32,
    pub kind: Kind,
    pub date_ms: i64,
    pub title: String,
    pub excerpt: String,
}

#[derive(Debug, Serialize)]
pub struct SimilarHit {
    #[serde(flatten)]
    pub hit: Hit,
    pub shared: Vec<String>,
}

#[derive(Debug, Serialize)]
pub struct Connections {
    pub links_in: Vec<Hit>,
    pub similar: Vec<SimilarHit>,
}

#[derive(Debug, Serialize, Clone)]
pub struct GraphNode {
    pub id: String,
    pub label: String,
    pub kind: String,
    pub path: Option<String>,
    pub line: Option<u32>,
    pub degree: u32,
}

#[derive(Debug, Serialize, Clone, PartialEq)]
pub struct GraphEdge {
    pub source: String,
    pub target: String,
    pub kind: String,
}

#[derive(Debug, Serialize)]
pub struct Graph {
    pub nodes: Vec<GraphNode>,
    pub edges: Vec<GraphEdge>,
}

pub fn parse_query(q: &str) -> ParsedQuery {
    let mut rest = q.to_string();
    let links = parse::link_spans(q);
    let tags = parse::tag_spans(q);
    for (s, e, _) in links.iter().chain(&tags) {
        rest.replace_range(*s..*e, &" ".repeat(e - s));
    }
    ParsedQuery {
        // Only letters and digits reach FTS, so operators and quotes cannot break the query.
        words: rest
            .split(|c: char| !c.is_alphanumeric())
            .filter(|w| !w.is_empty())
            .map(str::to_lowercase)
            .collect(),
        tags: tags.into_iter().map(|t| t.2).collect(),
        links: links.into_iter().map(|l| l.2).collect(),
    }
}

const LIMIT: i64 = 200;
const EXCERPT_CHARS: i64 = 140;

fn kind_of(s: &str) -> Kind {
    if s == "capture" {
        Kind::Capture
    } else {
        Kind::Note
    }
}

fn abs(notes: &Path, rel: &str) -> String {
    notes.join(rel).to_string_lossy().into_owned()
}

fn hit_from(notes: &Path, r: &rusqlite::Row) -> rusqlite::Result<Hit> {
    let rel: String = r.get(0)?;
    let kind: String = r.get(2)?;
    Ok(Hit {
        path: abs(notes, &rel),
        line: r.get(1)?,
        kind: kind_of(&kind),
        date_ms: r.get(3)?,
        title: r.get(4)?,
        excerpt: r.get(5)?,
    })
}

/// SQL that matches a link target written as `name` or `folder/name`.
const LINK_MATCH: &str = "(l.target = ? OR l.target LIKE '%/' || ?)";

pub fn search(
    ix: &Index,
    notes: &Path,
    q: &ParsedQuery,
    from_ms: Option<i64>,
    to_ms: Option<i64>,
) -> Result<Vec<Hit>, IndexError> {
    let mut args: Vec<rusqlite::types::Value> = Vec::new();
    let has_words = !q.words.is_empty();
    let mut sql = if has_words {
        let phrase = q
            .words
            .iter()
            .map(|w| format!("\"{}\"*", w.replace('"', "\"\"")))
            .collect::<Vec<_>>()
            .join(" ");
        args.push(phrase.into());
        "SELECT t.rel, t.line, t.kind, t.date_ms, t.title, \
         snippet(thoughts_fts, 0, char(1), char(2), '…', 16) \
         FROM thoughts_fts JOIN thoughts t ON t.id = thoughts_fts.rowid WHERE thoughts_fts MATCH ?"
            .to_string()
    } else {
        format!(
            "SELECT t.rel, t.line, t.kind, t.date_ms, t.title, substr(t.body, 1, {EXCERPT_CHARS}) FROM thoughts t WHERE 1"
        )
    };
    if let Some(f) = from_ms {
        sql.push_str(" AND t.date_ms >= ?");
        args.push(f.into());
    }
    if let Some(t) = to_ms {
        sql.push_str(" AND t.date_ms <= ?");
        args.push(t.into());
    }
    for tag in &q.tags {
        sql.push_str(" AND EXISTS (SELECT 1 FROM tags g WHERE g.thought = t.id AND g.tag = ?)");
        args.push(tag.clone().into());
    }
    for link in &q.links {
        sql.push_str(&format!(
            " AND EXISTS (SELECT 1 FROM links l WHERE l.thought = t.id AND {LINK_MATCH})"
        ));
        args.push(link.clone().into());
        args.push(link.clone().into());
    }
    sql.push_str(if has_words {
        " ORDER BY bm25(thoughts_fts)"
    } else {
        " ORDER BY t.date_ms DESC"
    });
    sql.push_str(&format!(" LIMIT {LIMIT}"));
    let mut st = ix.conn.prepare(&sql)?;
    let rows = st.query_map(rusqlite::params_from_iter(args), |r| hit_from(notes, r))?;
    Ok(rows.collect::<Result<_, _>>()?)
}

/// Lowercase names that a wikilink to `rel` may use: its stem and its path without `.md`.
fn link_names(rel: &str) -> (String, String) {
    let no_ext = rel.trim_end_matches(".md").to_lowercase();
    let stem = no_ext.rsplit('/').next().unwrap_or(&no_ext).to_string();
    (stem, no_ext)
}

pub fn connections(ix: &Index, notes: &Path, rel: &str) -> Result<Connections, IndexError> {
    let (stem, no_ext) = link_names(rel);
    let mut st = ix.conn.prepare(&format!(
        "SELECT DISTINCT t.rel, t.line, t.kind, t.date_ms, t.title, substr(t.body, 1, {EXCERPT_CHARS}) \
         FROM thoughts t JOIN links l ON l.thought = t.id \
         WHERE t.rel != ?1 AND (l.target = ?2 OR l.target = ?3) ORDER BY t.date_ms DESC LIMIT {LIMIT}"
    ))?;
    let links_in = st
        .query_map(rusqlite::params![rel, stem, no_ext], |r| hit_from(notes, r))?
        .collect::<Result<Vec<_>, _>>()?;

    let mut st = ix.conn.prepare(&format!(
        "SELECT o.rel, o.line, o.kind, o.date_ms, o.title, substr(o.body, 1, {EXCERPT_CHARS}), max(s.score), s.shared \
         FROM thoughts me JOIN similar s ON s.a = me.id OR s.b = me.id \
         JOIN thoughts o ON o.id = CASE WHEN s.a = me.id THEN s.b ELSE s.a END \
         WHERE me.rel = ?1 AND o.rel != ?1 GROUP BY o.id ORDER BY max(s.score) DESC LIMIT 10"
    ))?;
    let similar = st
        .query_map([rel], |r| {
            let shared: String = r.get(7)?;
            Ok(SimilarHit {
                hit: hit_from(notes, r)?,
                shared: shared
                    .split(',')
                    .filter(|s| !s.is_empty())
                    .map(String::from)
                    .collect(),
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(Connections { links_in, similar })
}

pub fn graph(ix: &Index, notes: &Path) -> Result<Graph, IndexError> {
    let mut nodes: Vec<GraphNode> = Vec::new();
    let mut by_thought: HashMap<i64, String> = HashMap::new();
    let mut note_by_rel: HashMap<String, String> = HashMap::new();
    {
        let mut st = ix
            .conn
            .prepare("SELECT id, rel, line, kind, title FROM thoughts")?;
        let rows = st.query_map([], |r| {
            Ok((
                r.get::<_, i64>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, u32>(2)?,
                r.get::<_, String>(3)?,
                r.get::<_, String>(4)?,
            ))
        })?;
        for row in rows {
            let (id, rel, line, kind, title) = row?;
            let node_id = if kind == "capture" {
                format!("c:{rel}:{line}")
            } else {
                format!("n:{rel}")
            };
            if kind != "capture" {
                note_by_rel.insert(rel.clone(), node_id.clone());
            }
            by_thought.insert(id, node_id.clone());
            nodes.push(GraphNode {
                id: node_id,
                label: title,
                kind,
                path: Some(abs(notes, &rel)),
                line: Some(line),
                degree: 0,
            });
        }
    }
    // Wikilink resolution: by `folder/name` when given, else by name; the shortest path wins.
    let mut by_name: HashMap<String, String> = HashMap::new();
    let mut rels: Vec<&String> = note_by_rel.keys().collect();
    rels.sort_by_key(|r| (r.len(), r.to_string()));
    for rel in rels.into_iter().rev() {
        let (stem, no_ext) = link_names(rel);
        by_name.insert(stem, rel.clone());
        by_name.insert(no_ext, rel.clone());
    }

    let mut edges: Vec<GraphEdge> = Vec::new();
    let mut seen: HashSet<(String, String, &str)> = HashSet::new();
    let mut push = |edges: &mut Vec<GraphEdge>, s: &str, t: &str, k: &'static str| {
        if s != t && seen.insert((s.to_string(), t.to_string(), k)) {
            edges.push(GraphEdge {
                source: s.into(),
                target: t.into(),
                kind: k.into(),
            });
        }
    };
    let mut st = ix.conn.prepare("SELECT thought, target FROM links")?;
    for row in st.query_map([], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?)))? {
        let (thought, target) = row?;
        if let (Some(src), Some(rel)) = (by_thought.get(&thought), by_name.get(&target)) {
            push(&mut edges, src, &note_by_rel[rel], "link");
        }
    }
    let mut tag_nodes: HashSet<String> = HashSet::new();
    let mut st = ix.conn.prepare("SELECT thought, tag FROM tags")?;
    for row in st.query_map([], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?)))? {
        let (thought, tag) = row?;
        if let Some(src) = by_thought.get(&thought) {
            let t = format!("t:{tag}");
            if tag_nodes.insert(tag.clone()) {
                nodes.push(GraphNode {
                    id: t.clone(),
                    label: format!("#{tag}"),
                    kind: "tag".into(),
                    path: None,
                    line: None,
                    degree: 0,
                });
            }
            push(&mut edges, src, &t, "tag");
        }
    }
    let mut st = ix.conn.prepare("SELECT a, b FROM similar")?;
    for row in st.query_map([], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, i64>(1)?)))? {
        let (a, b) = row?;
        if let (Some(x), Some(y)) = (by_thought.get(&a), by_thought.get(&b)) {
            push(&mut edges, x, y, "similar");
        }
    }
    let mut degree: HashMap<&str, u32> = HashMap::new();
    for e in &edges {
        *degree.entry(&e.source).or_default() += 1;
        *degree.entry(&e.target).or_default() += 1;
    }
    for n in &mut nodes {
        n.degree = degree.get(n.id.as_str()).copied().unwrap_or(0);
    }
    Ok(Graph { nodes, edges })
}

pub fn timeline(ix: &Index, notes: &Path, q: &ParsedQuery) -> Result<Vec<Hit>, IndexError> {
    let subject = ParsedQuery {
        words: Vec::new(),
        tags: q.tags.clone(),
        links: q.links.clone(),
    };
    if subject.tags.is_empty() && subject.links.is_empty() {
        return Ok(Vec::new());
    }
    search(ix, notes, &subject, None, None)
}

/// Absolute paths of notes with a thought whose text contains `text` (case-sensitive).
/// Reads the index only; `text` is a bound parameter.
pub fn notes_containing(ix: &Index, notes: &Path, text: &str) -> Result<Vec<String>, IndexError> {
    if text.trim().is_empty() {
        return Ok(Vec::new());
    }
    let mut st = ix
        .conn
        .prepare("SELECT DISTINCT rel FROM thoughts WHERE instr(body, ?1) > 0 ORDER BY rel")?;
    let rows = st.query_map([text], |r| r.get::<_, String>(0))?;
    let mut out = Vec::new();
    for rel in rows {
        out.push(abs(notes, &rel?));
    }
    Ok(out)
}

#[derive(Serialize, Debug, PartialEq)]
pub struct DayCounts {
    pub day: String,
    pub captures: u32,
    pub notes: u32,
}

fn local_midnight_ms(d: NaiveDate) -> i64 {
    Local
        .from_local_datetime(&d.and_time(NaiveTime::MIN))
        .earliest()
        .map_or(0, |t| t.timestamp_millis())
}

/// Captures and edited notes per local day, `from..=to`; days with nothing are left out.
/// Daily pages, `Reviews/` and `About me.md` never count as notes. Reads the index only.
pub fn day_counts(
    ix: &Index,
    from: NaiveDate,
    to: NaiveDate,
) -> Result<Vec<DayCounts>, IndexError> {
    let end = to.succ_opt().unwrap_or(to);
    let mut st = ix.conn.prepare(
        "SELECT kind, date_ms FROM thoughts WHERE date_ms >= ?1 AND date_ms < ?2 AND (kind = 'capture' OR \
         (kind = 'note' AND rel NOT LIKE 'daily/%' AND rel NOT LIKE 'Reviews/%' AND rel <> 'About me.md'))",
    )?;
    let rows = st.query_map([local_midnight_ms(from), local_midnight_ms(end)], |r| {
        Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?))
    })?;
    let mut days: BTreeMap<NaiveDate, (u32, u32)> = BTreeMap::new();
    for row in rows {
        let (kind, ms) = row?;
        let Some(day) = Local
            .timestamp_millis_opt(ms)
            .earliest()
            .map(|t| t.date_naive())
        else {
            continue;
        };
        let e = days.entry(day).or_default();
        if kind == "capture" {
            e.0 += 1;
        } else {
            e.1 += 1;
        }
    }
    Ok(days
        .into_iter()
        .map(|(d, (captures, notes))| DayCounts {
            day: d.format("%Y-%m-%d").to_string(),
            captures,
            notes,
        })
        .collect())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::index::db::tests::thought;
    use crate::index::similar;
    use crate::index::thoughts::Thought;

    fn at(line: u32, kind: Kind, date_ms: i64, body: &str) -> Thought {
        Thought {
            date_ms,
            ..thought(line, kind, body)
        }
    }

    fn seeded() -> Index {
        let mut ix = Index::open_in_memory().unwrap();
        ix.replace_file(
            "people/Sam.md",
            50,
            &[at(1, Kind::Note, 50, "# Sam\nfriend from work")],
        )
        .unwrap();
        ix.replace_file(
            "daily/2026-11-06.md",
            0,
            &[
                at(
                    4,
                    Kind::Capture,
                    100,
                    "Ask [[Sam]] about the lease renewal #work",
                ),
                at(5, Kind::Capture, 200, "Café au lait with Sam #home"),
            ],
        )
        .unwrap();
        ix.replace_file(
            "lease.md",
            300,
            &[at(1, Kind::Note, 300, "lease renewal letter #work")],
        )
        .unwrap();
        similar::recompute(&mut ix).unwrap();
        ix
    }

    fn titles(h: &[Hit]) -> Vec<&str> {
        h.iter().map(|x| x.title.as_str()).collect()
    }

    #[test]
    fn parse_query_splits_kinds() {
        let q = parse_query("Lease #Work [[Sam Smith]] renewal");
        assert_eq!(q.words, ["lease", "renewal"]);
        assert_eq!(q.tags, ["work"]);
        assert_eq!(q.links, ["sam smith"]);
    }

    #[test]
    fn search_odd_text_never_errors() {
        let ix = seeded();
        for q in [
            "\"",
            "*",
            "-x",
            "AND",
            "(",
            "#",
            "[[",
            "a\"b OR (c",
            "NEAR(x y)",
        ] {
            assert!(
                search(&ix, Path::new("/n"), &parse_query(q), None, None).is_ok(),
                "{q}"
            );
        }
    }

    #[test]
    fn search_unicode() {
        let ix = seeded();
        let h = search(&ix, Path::new("/n"), &parse_query("café"), None, None).unwrap();
        assert_eq!(h.len(), 1);
        assert!(h[0].excerpt.contains('\u{1}'));
        assert_eq!(h[0].path, "/n/daily/2026-11-06.md");
        assert_eq!((h[0].line, h[0].kind.clone()), (5, Kind::Capture));
    }

    #[test]
    fn search_prefix_words() {
        let ix = seeded();
        let h = search(&ix, Path::new("/n"), &parse_query("renew"), None, None).unwrap();
        assert_eq!(h.len(), 2);
    }

    #[test]
    fn search_date_range_and_tag() {
        let ix = seeded();
        let h = search(
            &ix,
            Path::new("/n"),
            &parse_query("#work"),
            Some(50),
            Some(150),
        )
        .unwrap();
        assert_eq!(titles(&h), ["Ask [[Sam]"]);
        let all = search(&ix, Path::new("/n"), &parse_query("#work"), None, None).unwrap();
        assert_eq!(all.len(), 2);
        assert!(
            all[0].date_ms > all[1].date_ms,
            "newest first without words"
        );
    }

    #[test]
    fn connections_backlinks_and_similar() {
        let ix = seeded();
        let c = connections(&ix, Path::new("/n"), "people/Sam.md").unwrap();
        assert_eq!(titles(&c.links_in), ["Ask [[Sam]"]);
        let c = connections(&ix, Path::new("/n"), "lease.md").unwrap();
        assert_eq!(c.similar.len(), 1);
        assert_eq!(c.similar[0].hit.line, 4);
        assert!(c.similar[0].shared.contains(&"lease".to_string()));
    }

    #[test]
    fn graph_nodes_edges_ids() {
        let ix = seeded();
        let g = graph(&ix, Path::new("/n")).unwrap();
        let ids: Vec<&str> = g.nodes.iter().map(|n| n.id.as_str()).collect();
        for id in [
            "n:people/Sam.md",
            "c:daily/2026-11-06.md:4",
            "n:lease.md",
            "t:work",
            "t:home",
        ] {
            assert!(ids.contains(&id), "missing {id}");
        }
        let edge = |s: &str, t: &str, k: &str| GraphEdge {
            source: s.into(),
            target: t.into(),
            kind: k.into(),
        };
        assert!(
            g.edges
                .contains(&edge("c:daily/2026-11-06.md:4", "n:people/Sam.md", "link"))
        );
        assert!(g.edges.contains(&edge("n:lease.md", "t:work", "tag")));
        assert!(g.edges.iter().any(|e| e.kind == "similar"));
        let sam = g.nodes.iter().find(|n| n.id == "n:people/Sam.md").unwrap();
        assert_eq!(sam.path.as_deref(), Some("/n/people/Sam.md"));
        let work = g.nodes.iter().find(|n| n.id == "t:work").unwrap();
        assert_eq!(
            (work.degree, work.kind.as_str(), work.label.as_str()),
            (2, "tag", "#work")
        );
    }

    #[test]
    fn timeline_newest_first() {
        let ix = seeded();
        let h = timeline(&ix, Path::new("/n"), &parse_query("#work")).unwrap();
        assert_eq!(h.iter().map(|x| x.date_ms).collect::<Vec<_>>(), [300, 100]);
        let h = timeline(&ix, Path::new("/n"), &parse_query("[[Sam]]")).unwrap();
        assert_eq!(h.len(), 1);
    }

    #[test]
    fn day_counts_buckets_captures_and_notes_by_local_day() {
        use crate::index::thoughts::split;
        use chrono::{Local, NaiveDate, TimeZone};
        let ms = |d: u32, h: u32| {
            Local
                .with_ymd_and_hms(2026, 12, d, h, 0, 0)
                .earliest()
                .unwrap()
                .timestamp_millis()
        };
        let mut ix = Index::open_in_memory().unwrap();
        let mut put = |rel: &str, content: &str, mtime: i64| {
            ix.replace_file(rel, mtime, &split(rel, content, mtime))
                .unwrap()
        };
        put(
            "daily/2026-12-15.md",
            "# Tuesday\n\n## Captured\n- 09:12 one\n- 11:40 two\n\n## Plans\nWalk more\n",
            ms(15, 12),
        );
        put("Ideas.md", "# Ideas\nsomething", ms(16, 12));
        put("Reviews/2026-W51.md", "# Review\ntext", ms(16, 12));
        put("About me.md", "# About me\ntext", ms(16, 12));
        put("Old.md", "# Old\ntext", ms(1, 12));
        let d = |day| NaiveDate::from_ymd_opt(2026, 12, day).unwrap();
        let day = |s: &str, captures, notes| DayCounts {
            day: s.into(),
            captures,
            notes,
        };
        assert_eq!(
            day_counts(&ix, d(14), d(20)).unwrap(),
            [day("2026-12-15", 2, 0), day("2026-12-16", 0, 1)]
        );
    }

    #[test]
    fn notes_containing_matches_substring_once_sorted() {
        let mut ix = Index::open_in_memory().unwrap();
        let t = |l, b| at(l, Kind::Note, 1, b);
        ix.replace_file(
            "b.md",
            0,
            &[
                t(1, "- [A](https://a.com/x)"),
                t(2, "see https://a.com/x again"),
            ],
        )
        .unwrap();
        ix.replace_file("a.md", 0, &[t(1, "- [A](https://a.com/x#part)")])
            .unwrap();
        ix.replace_file("c.md", 0, &[t(1, "https://a.com/xyz")])
            .unwrap();
        ix.replace_file("d.md", 0, &[t(1, "https://other.com")])
            .unwrap();
        let n = Path::new("/n");
        assert_eq!(
            notes_containing(&ix, n, "https://a.com/x").unwrap(),
            ["/n/a.md", "/n/b.md", "/n/c.md"]
        );
        assert_eq!(
            notes_containing(&ix, n, "https://a.com/xyz").unwrap(),
            ["/n/c.md"]
        );
        assert!(notes_containing(&ix, n, "").unwrap().is_empty());
        assert!(notes_containing(&ix, n, "  ").unwrap().is_empty());
        assert!(notes_containing(&ix, n, "100%_").unwrap().is_empty());
    }
}
