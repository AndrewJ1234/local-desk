//! The saved weekly review note (Markdown) and cleaning/parsing of the local model's JSON answer.
//! Pure: no I/O, no network. Model output is untrusted, so everything goes through `clean_text`.
use chrono::{Datelike, Duration, NaiveDate, Weekday};
use serde::{Deserialize, Serialize};

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
pub struct Rule {
    pub rule: String,
    pub why: String,
    pub source: String,
}

/// `rules` = open rules only; added and dismissed ones are kept as plain text.
#[derive(Serialize, Clone, Debug, PartialEq, Default)]
pub struct ReviewNote {
    pub week: String,
    pub summary: String,
    pub numbers: Vec<String>,
    pub rules: Vec<Rule>,
    pub added: Vec<String>,
    pub dismissed: Vec<String>,
}

pub fn week_label(monday: NaiveDate) -> Result<String, String> {
    if monday.weekday() != Weekday::Mon {
        return Err("not a Monday".to_string());
    }
    let w = monday.iso_week();
    Ok(format!("{}-W{:02}", w.year(), w.week()))
}

pub fn title(monday: NaiveDate) -> String {
    let sunday = monday + Duration::days(6);
    let end = if sunday.month() == monday.month() {
        sunday.format("%-d").to_string()
    } else {
        sunday.format("%b %-d").to_string()
    };
    format!("Week of {} – {end}", monday.format("%b %-d"))
}

/// `[a](b)` -> `a`.
fn strip_links(s: &str) -> String {
    let mut out = String::new();
    let mut rest = s;
    while let Some(i) = rest.find('[') {
        let after = &rest[i + 1..];
        let link = after.find("](").and_then(|j| {
            after[j + 2..].find(')').map(|k| (j, j + 2 + k))
        });
        match link {
            Some((j, end)) if !after[..j].contains('[') => {
                out.push_str(&rest[..i]);
                out.push_str(&after[..j]);
                rest = &after[end + 1..];
            }
            _ => {
                out.push_str(&rest[..=i]);
                rest = after;
            }
        }
    }
    out.push_str(rest);
    out
}

/// Removes `<...>` tags.
fn strip_tags(s: &str) -> String {
    let mut out = String::new();
    let mut rest = s;
    while let Some(i) = rest.find('<') {
        match rest[i..].find('>') {
            Some(j) => {
                out.push_str(&rest[..i]);
                rest = &rest[i + j + 1..];
            }
            None => break,
        }
    }
    out.push_str(rest);
    out
}

/// Plain one-line text: no links, tags, newlines, em dashes or list/heading markers; at most `max_chars`.
pub fn clean_text(s: &str, max_chars: usize) -> String {
    let s = strip_tags(&strip_links(s)).replace('—', "-");
    let mut s = s.split_whitespace().collect::<Vec<_>>().join(" ");
    loop {
        let t = s
            .trim_start_matches(|c| matches!(c, '#' | '-' | '*' | ' '))
            .trim_start_matches("[ ]")
            .trim_start_matches("[x]");
        if t.len() == s.len() {
            break;
        }
        s = t.to_string();
    }
    if s.chars().count() <= max_chars {
        return s;
    }
    let cut: String = s.chars().take(max_chars.saturating_sub(1)).collect();
    format!("{}…", cut.trim_end())
}

const UNREADABLE: &str = "Summary failed: the model's answer was not readable.";

pub fn parse_answer(raw: &str) -> Result<(String, Vec<Rule>), String> {
    #[derive(Deserialize)]
    struct RawRule {
        #[serde(default)]
        rule: Option<String>,
        #[serde(default)]
        why: Option<String>,
        #[serde(default)]
        source: Option<String>,
    }
    #[derive(Deserialize)]
    struct Answer {
        summary: String,
        #[serde(default)]
        rules: Option<Vec<RawRule>>,
    }
    let (a, b) = (raw.find('{'), raw.rfind('}'));
    let json = match (a, b) {
        (Some(a), Some(b)) if a < b => &raw[a..=b],
        _ => return Err(UNREADABLE.to_string()),
    };
    let ans: Answer = serde_json::from_str(json).map_err(|_| UNREADABLE.to_string())?;
    let rules = ans
        .rules
        .unwrap_or_default()
        .iter()
        .map(|r| Rule {
            rule: clean_text(r.rule.as_deref().unwrap_or(""), 80),
            why: clean_text(r.why.as_deref().unwrap_or(""), 140),
            source: clean_text(r.source.as_deref().unwrap_or(""), 40),
        })
        .filter(|r| !r.rule.is_empty())
        .take(3)
        .collect();
    Ok((clean_text(&ans.summary, 600), rules))
}

pub fn render(monday: NaiveDate, note: &ReviewNote) -> String {
    let mut o = format!(
        "---\nweek: {}\nmade: on this Mac (local model)\n---\n# {}\n## Summary\n{}\n## Numbers\n",
        note.week,
        title(monday),
        note.summary
    );
    for n in &note.numbers {
        o.push_str(&format!("- {n}\n"));
    }
    o.push_str("## Suggested rules\n");
    for r in &note.rules {
        o.push_str(&format!("- [ ] {} — {} — {}\n", r.rule, r.why, r.source));
    }
    for a in &note.added {
        o.push_str(&format!("- [x] {a}\n"));
    }
    o.push_str("## Dismissed\n");
    for d in &note.dismissed {
        o.push_str(&format!("- {d}\n"));
    }
    o
}

/// Inverse of `render`; missing sections stay empty. Never panics.
pub fn parse(text: &str) -> ReviewNote {
    let mut n = ReviewNote::default();
    let mut section = "";
    let mut summary: Vec<&str> = vec![];
    for line in text.lines() {
        let line = line.trim();
        if let Some(h) = line.strip_prefix("## ") {
            section = h;
            continue;
        }
        if section.is_empty() {
            if let Some(w) = line.strip_prefix("week:") {
                n.week = w.trim().to_string();
            }
            continue;
        }
        let item = line.strip_prefix("- ").map(str::trim);
        match (section, item) {
            ("Summary", _) if !line.is_empty() => summary.push(line),
            ("Numbers", Some(i)) => n.numbers.push(i.to_string()),
            ("Suggested rules", Some(i)) => {
                if let Some(a) = i.strip_prefix("[x]") {
                    n.added.push(a.trim().to_string());
                } else if let Some(o) = i.strip_prefix("[ ]") {
                    // `clean_text` removes em dashes, so they only ever separate the parts.
                    let mut p = o.split('—').map(|s| s.trim().to_string());
                    n.rules.push(Rule {
                        rule: p.next().unwrap_or_default(),
                        why: p.next().unwrap_or_default(),
                        source: p.next().unwrap_or_default(),
                    });
                }
            }
            ("Dismissed", Some(i)) => n.dismissed.push(i.to_string()),
            _ => {}
        }
    }
    n.summary = summary.join("\n");
    n
}

#[cfg(test)]
mod tests {
    use super::*;

    fn d(y: i32, m: u32, day: u32) -> NaiveDate {
        NaiveDate::from_ymd_opt(y, m, day).unwrap()
    }

    #[test]
    fn labels() {
        assert_eq!(week_label(d(2026, 12, 14)).unwrap(), "2026-W51");
        assert_eq!(week_label(d(2026, 12, 28)).unwrap(), "2026-W53");
        assert_eq!(week_label(d(2027, 1, 4)).unwrap(), "2027-W01");
        assert!(week_label(d(2026, 12, 15)).is_err());
    }

    #[test]
    fn titles() {
        assert_eq!(title(d(2026, 12, 14)), "Week of Dec 14 – 20");
        assert_eq!(title(d(2026, 11, 30)), "Week of Nov 30 – Dec 6");
    }

    #[test]
    fn cleans() {
        assert_eq!(
            clean_text("## See [docs](http://x.io) <b>now</b>\n— ok", 100),
            "See docs now - ok"
        );
        let c = clean_text(&"a".repeat(300), 80);
        assert_eq!(c.chars().count(), 80);
        assert!(c.ends_with('…'));
    }

    #[test]
    fn answer() {
        let raw = "Sure! {\"summary\":\"A good week.\",\"rules\":[{\"rule\":\"Stop at 11\",\"why\":\"late 3 days\",\"source\":\"daily pages\"}]} hope this helps";
        let (s, r) = parse_answer(raw).unwrap();
        assert_eq!(s, "A good week.");
        assert_eq!(
            r,
            vec![Rule { rule: "Stop at 11".into(), why: "late 3 days".into(), source: "daily pages".into() }]
        );
        let five = format!(
            "{{\"summary\":\"x\",\"rules\":[{}]}}",
            vec!["{\"rule\":\"r\",\"why\":\"w\",\"source\":\"s\"}"; 5].join(",")
        );
        assert_eq!(parse_answer(&five).unwrap().1.len(), 3);
        assert!(parse_answer("no json").is_err());
        assert!(parse_answer("{\"summary\": 3}").is_err());
    }

    #[test]
    fn answer_nulls_and_empties() {
        let (s, r) = parse_answer("{\"summary\":\"ok\",\"rules\":null}").unwrap();
        assert_eq!((s.as_str(), r.len()), ("ok", 0));
        let (_, r) = parse_answer("{\"summary\":\"ok\",\"rules\":[{\"rule\":\"a\",\"why\":null,\"source\":null}]}").unwrap();
        assert_eq!(r[0].why, "");
        assert!(parse_answer("{\"summary\":null}").is_err());
        let raw = "{\"summary\":\"ok\",\"rules\":[{\"rule\":null},{\"rule\":\"a\"},{\"rule\":\"b\"},{\"rule\":\"c\"}]}";
        let names: Vec<_> = parse_answer(raw).unwrap().1.into_iter().map(|r| r.rule).collect();
        assert_eq!(names, ["a", "b", "c"]);
        let raw = format!(
            "{{\"summary\":\"ok\",\"rules\":[{{\"rule\":\"[x](http://y) <b>z</b>\",\"why\":\"{}\"}}]}}",
            "w".repeat(200)
        );
        let r = parse_answer(&raw).unwrap().1;
        assert_eq!(r[0].rule, "x z");
        assert!(r[0].why.chars().count() <= 140);
    }

    #[test]
    fn round_trip() {
        let m = d(2026, 12, 14);
        let n = ReviewNote {
            week: "2026-W51".into(),
            summary: clean_text("A good week — mostly.", 600),
            numbers: vec!["Notes: 12".into(), "Habits: 80%".into()],
            rules: vec![
                Rule { rule: "Stop at 11".into(), why: "late 3 days".into(), source: "daily pages".into() },
                Rule { rule: "Walk".into(), why: String::new(), source: String::new() },
            ],
            added: vec!["Read daily".into()],
            dismissed: vec!["Old rule".into()],
        };
        assert_eq!(parse(&render(m, &n)), n);
    }

    #[test]
    fn partial() {
        let n = parse("# Week of Dec 14 – 20\n## Dismissed\n- Old rule\n");
        assert_eq!(
            n,
            ReviewNote { dismissed: vec!["Old rule".into()], ..Default::default() }
        );
    }
}
