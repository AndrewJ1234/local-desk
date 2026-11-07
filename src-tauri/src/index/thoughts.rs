//! Splits one notes file into thoughts: one per capture, plus the rest of the file as a note.
use crate::daily::parse_captures;
use chrono::{Local, NaiveDate, NaiveTime, TimeZone};
use std::collections::HashSet;

#[derive(Debug, Clone, PartialEq, serde::Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Note,
    Capture,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Thought {
    pub line: u32, // 1-based
    pub kind: Kind,
    pub date_ms: i64,
    pub title: String,
    pub body: String,
}

fn local_ms(date: NaiveDate, time: NaiveTime) -> i64 {
    Local
        .from_local_datetime(&date.and_time(time))
        .earliest()
        .map_or(0, |d| d.timestamp_millis())
}

/// `daily/YYYY-MM-DD.md` → its date.
fn daily_date(rel: &str) -> Option<NaiveDate> {
    let stem = rel.strip_prefix("daily/")?.strip_suffix(".md")?;
    NaiveDate::parse_from_str(stem, "%Y-%m-%d").ok()
}

fn first_line_title(text: &str) -> String {
    text.lines().next().unwrap_or("").chars().take(60).collect()
}

pub fn split(rel: &str, content: &str, mtime_ms: i64) -> Vec<Thought> {
    let mut out = Vec::new();
    let date = daily_date(rel);
    let mut capture_lines = HashSet::new();
    if let Some(day) = date {
        for c in parse_captures(content) {
            let n = c.text.split('\n').count();
            capture_lines.extend(c.line..c.line + n);
            let time = NaiveTime::parse_from_str(&c.time, "%H:%M").unwrap_or_default();
            out.push(Thought {
                line: c.line as u32,
                kind: Kind::Capture,
                date_ms: local_ms(day, time),
                title: first_line_title(&c.text),
                body: c.text,
            });
        }
    }
    let body: Vec<&str> = content
        .lines()
        .enumerate()
        .filter(|(i, _)| !capture_lines.contains(&(i + 1)))
        .map(|(_, l)| l)
        .collect();
    let heading = body
        .iter()
        .find_map(|l| l.strip_prefix("# "))
        .map(str::trim);
    // A daily page holding only its title and the capture heading is not a thought of its own.
    let has_content = body.iter().any(|l| {
        let l = l.trim();
        !l.is_empty() && !(date.is_some() && (l.starts_with("# ") || l == "## Captured"))
    });
    if has_content {
        let stem = rel
            .rsplit('/')
            .next()
            .unwrap_or(rel)
            .trim_end_matches(".md");
        out.insert(
            0,
            Thought {
                line: 1,
                kind: Kind::Note,
                date_ms: date.map_or(mtime_ms, |d| local_ms(d, NaiveTime::MIN)),
                title: heading.unwrap_or(stem).to_string(),
                body: body.join("\n"),
            },
        );
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn local_ms(y: i32, m: u32, d: u32, h: u32, min: u32) -> i64 {
        let dt = NaiveDate::from_ymd_opt(y, m, d)
            .unwrap()
            .and_hms_opt(h, min, 0)
            .unwrap();
        Local
            .from_local_datetime(&dt)
            .earliest()
            .unwrap()
            .timestamp_millis()
    }

    const DAY: &str = "# Friday, November 6, 2026\n\n## Captured\n- 09:12 Ask Sam about the lease #work\n- 11:40 split screen\n  notes next to video\n\n## Plans\nWalk more\n";

    #[test]
    fn daily_page_yields_captures_and_body() {
        let t = split("daily/2026-11-06.md", DAY, 0);
        let caps: Vec<_> = t.iter().filter(|x| x.kind == Kind::Capture).collect();
        assert_eq!(caps.len(), 2);
        assert_eq!((caps[0].line, caps[1].line), (4, 5));
        assert_eq!(caps[0].title, "Ask Sam about the lease #work");
        assert_eq!(caps[0].date_ms, local_ms(2026, 11, 6, 9, 12));
        assert_eq!(caps[1].body, "split screen\nnotes next to video");
        let note = t.iter().find(|x| x.kind == Kind::Note).unwrap();
        assert_eq!(note.line, 1);
        assert_eq!(note.date_ms, local_ms(2026, 11, 6, 0, 0));
        assert!(note.body.contains("## Plans") && note.body.contains("Walk more"));
        assert!(!note.body.contains("lease") && !note.body.contains("video"));
    }

    #[test]
    fn daily_title_only_yields_only_captures() {
        let day = "# Friday, November 6, 2026\n\n## Captured\n- 09:12 one\n";
        let t = split("daily/2026-11-06.md", day, 0);
        assert_eq!(t.len(), 1);
        assert_eq!(t[0].kind, Kind::Capture);
    }

    #[test]
    fn plain_note_uses_heading_and_mtime() {
        let t = split("ideas.md", "intro\n# Ideas\nmore", 1234);
        assert_eq!(t.len(), 1);
        assert_eq!(
            (t[0].kind.clone(), t[0].title.as_str(), t[0].date_ms),
            (Kind::Note, "Ideas", 1234)
        );
    }

    #[test]
    fn note_without_heading_uses_stem() {
        assert_eq!(split("work/stuck.md", "text", 0)[0].title, "stuck");
    }
}
