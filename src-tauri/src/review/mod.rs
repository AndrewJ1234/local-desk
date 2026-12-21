//! Weekly review commands. Privacy-critical: the week's daily pages go to the local model
//! (loopback Ollama only) and the only writes are `notes/Reviews/<ISO week>.md` and the
//! `## My rules` section of `notes/About me.md`, with paths built here from the notes folder
//! and a validated Monday.
pub mod note;

use crate::habits::parse_day;
use crate::history::{Who, save as save_note};
use crate::ollama::{self, AskError};
use crate::paths::notes_dir;
use chrono::{Duration, NaiveDate};
use note::{ReviewNote, clean_text, parse, parse_answer, render, week_label};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::State;

pub const START_OLLAMA: &str = "Start Ollama for summary + rules.";
pub const PULL_MODEL: &str = "Run \"ollama pull llama3.1\" for summary + rules.";

#[derive(Default)]
pub struct ReviewState {
    run: Mutex<()>,
}

pub fn review_path(notes: &Path, monday: NaiveDate) -> Result<PathBuf, String> {
    Ok(notes
        .join("Reviews")
        .join(format!("{}.md", week_label(monday)?)))
}

pub fn rules_path(notes: &Path) -> PathBuf {
    notes.join("About me.md")
}

/// Adds `line` at the end of the `## My rules` section, adding the heading if missing.
/// Every other line is kept as is.
pub fn add_rule_line(text: &str, line: &str) -> String {
    let mut lines: Vec<&str> = text.lines().collect();
    let Some(i) = lines.iter().position(|l| *l == "## My rules") else {
        return format!("{}\n\n## My rules\n\n{line}\n", text.trim_end());
    };
    let end = (i + 1..lines.len())
        .find(|&j| lines[j].starts_with("## ") || lines[j].starts_with("# "))
        .unwrap_or(lines.len());
    let mut at = end;
    while at > i + 1 && lines[at - 1].trim().is_empty() {
        at -= 1;
    }
    lines.insert(at, line);
    lines.join("\n") + "\n"
}

pub fn clamp_inputs(items: Vec<String>) -> Vec<String> {
    items
        .iter()
        .map(|s| clean_text(s, 200))
        .filter(|s| !s.is_empty())
        .take(12)
        .collect()
}

pub fn journal(notes: &Path, monday: NaiveDate) -> String {
    let mut out = String::new();
    for i in 0..7 {
        let d = monday + Duration::days(i);
        if let Ok(text) = fs::read_to_string(crate::daily::daily_path(notes, d)) {
            out.push_str(&format!("## {}\n{}\n", d.format("%Y-%m-%d"), text.trim()));
        }
    }
    out.chars().take(6000).collect()
}

pub fn prompt(numbers: &[String], facts: &[String], journal: &str, about: Option<&str>) -> String {
    let about = about.map_or(String::new(), |a| {
        format!("\n\nAbout the person, in their own words:\n{a}")
    });
    format!(
        "You review one week of a person's notes. Use only the text below; never invent numbers.\n\
Answer with JSON only: {{\"summary\": \"...\", \"rules\": [{{\"rule\": \"...\", \"why\": \"...\", \"source\": \"...\"}}]}}\n\
- summary: at most 90 words, plain text.\n\
- rules: at most 3, each rule at most 10 words. Base them on the facts, or on complaints repeated in the daily pages (then source is \"daily pages\").{}\n\n\
Numbers:\n{}\n\nFacts:\n{}\n\nDaily pages:\n{}\n",
        about,
        numbers.join("\n"),
        facts.join("\n"),
        journal
    )
}

pub fn load_in(notes: &Path, monday: NaiveDate) -> Result<Option<ReviewNote>, String> {
    let path = review_path(notes, monday)?;
    match fs::read_to_string(&path) {
        Ok(t) => {
            let mut n = parse(&t);
            n.week = week_label(monday)?;
            Ok(Some(n))
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(format!("Could not read the review ({e}).")),
    }
}

fn save(notes: &Path, monday: NaiveDate, note: &ReviewNote) -> Result<(), String> {
    let path = review_path(notes, monday)?;
    fs::create_dir_all(notes.join("Reviews"))
        .map_err(|e| format!("Could not save the review ({e})."))?;
    save_note(notes, &path, &render(monday, note), Who::Review)
        .map_err(|e| format!("Could not save the review ({e})."))
}

pub fn summary_in(
    notes: &Path,
    monday: NaiveDate,
    numbers: Vec<String>,
    facts: Vec<String>,
    regenerate: bool,
    ask: impl FnOnce(&str) -> Result<String, AskError>,
) -> Result<ReviewNote, String> {
    let old = load_in(notes, monday)?;
    if let (Some(n), false) = (&old, regenerate) {
        return Ok(n.clone());
    }
    let raw = ask(&prompt(
        &numbers,
        &facts,
        &journal(notes, monday),
        crate::about_me::for_prompt(notes).as_deref(),
    ))
    .map_err(|e| match e {
        AskError::NotRunning => START_OLLAMA.to_string(),
        AskError::NoModel => PULL_MODEL.to_string(),
        AskError::Failed(s) => format!("Summary failed ({s})."),
    })?;
    let (summary, mut rules) = parse_answer(&raw)?;
    let old = old.unwrap_or_default();
    let seen = |r: &str| {
        old.added
            .iter()
            .chain(&old.dismissed)
            .any(|x| x.eq_ignore_ascii_case(r))
    };
    rules.retain(|r| !seen(&r.rule));
    let note = ReviewNote {
        week: week_label(monday)?,
        summary,
        numbers,
        rules,
        added: old.added,
        dismissed: old.dismissed,
    };
    save(notes, monday, &note)?;
    Ok(note)
}

pub fn rule_in(
    notes: &Path,
    monday: NaiveDate,
    rule: &str,
    add: bool,
) -> Result<ReviewNote, String> {
    const GONE: &str = "That rule is not in this review.";
    let mut note = load_in(notes, monday)?.ok_or(GONE)?;
    let i = note.rules.iter().position(|r| r.rule == rule).ok_or(GONE)?;
    let r = note.rules.remove(i);
    if add {
        let path = rules_path(notes);
        let mut text = match fs::read_to_string(&path) {
            Ok(t) => t,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => "# About me\n".to_string(),
            Err(e) => return Err(format!("Could not read About me ({e}).")),
        };
        let line = format!("- {} (from {})", r.rule, note.week);
        if !text.lines().any(|l| l == line) {
            text = add_rule_line(&text, &line);
            save_note(notes, &path, &text, Who::Review)
                .map_err(|e| format!("Could not save About me ({e})."))?;
        }
        note.added.push(r.rule);
    } else {
        note.dismissed.push(r.rule);
    }
    save(notes, monday, &note)?;
    Ok(note)
}

fn monday_of(week_start: &str) -> Result<NaiveDate, String> {
    let d = parse_day(week_start)?;
    week_label(d)?;
    Ok(d)
}

#[tauri::command]
pub fn review_load(week_start: String) -> Result<Option<ReviewNote>, String> {
    load_in(&notes_dir(), monday_of(&week_start)?)
}

#[tauri::command(async)]
pub fn review_summary(
    week_start: String,
    numbers: Vec<String>,
    facts: Vec<String>,
    regenerate: bool,
    state: State<'_, ReviewState>,
) -> Result<ReviewNote, String> {
    let monday = monday_of(&week_start)?;
    let _g = state.run.lock().unwrap_or_else(|e| e.into_inner());
    summary_in(
        &notes_dir(),
        monday,
        clamp_inputs(numbers),
        clamp_inputs(facts),
        regenerate,
        |p| ollama::ask(p, 500, true, std::time::Duration::from_secs(120)),
    )
}

/// Shares `run` with `review_summary`: a summary run saves the note it read before the model
/// call, so a rule written meanwhile would be overwritten. Async so waiting never blocks the UI.
#[tauri::command(async)]
pub fn review_rule(
    week_start: String,
    rule: String,
    add: bool,
    state: State<'_, ReviewState>,
) -> Result<ReviewNote, String> {
    let monday = monday_of(&week_start)?;
    let _g = state.run.lock().unwrap_or_else(|e| e.into_inner());
    rule_in(&notes_dir(), monday, &rule, add)
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    // Notes live in a subfolder: history is written beside `notes/`, not into the shared temp dir.
    fn notes_of(t: &tempfile::TempDir) -> PathBuf {
        let n = t.path().join("notes");
        fs::create_dir_all(&n).unwrap();
        n
    }

    fn mon() -> NaiveDate {
        NaiveDate::from_ymd_opt(2026, 12, 14).unwrap()
    }
    const ANS: &str = r#"{"summary":"Good week.","rules":[{"rule":"Stop at 11","why":"tired","source":"daily pages"},{"rule":"Read daily","why":"x","source":"Reading"}]}"#;

    fn page(notes: &Path, d: &str, text: &str) {
        let p = notes.join("daily");
        fs::create_dir_all(&p).unwrap();
        fs::write(p.join(format!("{d}.md")), text).unwrap();
    }

    #[test]
    fn paths_are_validated() {
        let t = tempdir().unwrap();
        assert!(
            review_path(t.path(), mon())
                .unwrap()
                .ends_with("Reviews/2026-W51.md")
        );
        assert!(review_path(t.path(), mon() + Duration::days(1)).is_err());
    }

    #[test]
    fn clamps_inputs() {
        let mut v: Vec<String> = (0..20).map(|i| format!("item {i}")).collect();
        assert_eq!(clamp_inputs(v.clone()).len(), 12);
        v = vec!["a".repeat(500), String::new()];
        let c = clamp_inputs(v);
        assert_eq!(c.len(), 1);
        assert!(c[0].chars().count() <= 200);
    }

    #[test]
    fn journal_orders_and_clamps() {
        let t = tempdir().unwrap();
        page(t.path(), "2026-12-17", "later");
        page(t.path(), "2026-12-15", &"x".repeat(10_000));
        let j = journal(t.path(), mon());
        assert!(j.find("## 2026-12-15").unwrap() < j.find("## 2026-12-17").unwrap_or(usize::MAX));
        assert!(j.chars().count() <= 6000);
        page(t.path(), "2026-12-15", "short");
        let j = journal(t.path(), mon());
        assert!(j.find("## 2026-12-15").unwrap() < j.find("## 2026-12-17").unwrap());
    }

    #[test]
    fn prompt_has_inputs() {
        let p = prompt(
            &["Focus time 15h 24m (+38%)".to_string()],
            &["Reading: kept 1 of 5 this week.".to_string()],
            "## 2026-12-15\ntired",
            None,
        );
        assert!(!p.contains("About the person"));
        for s in [
            "Focus time 15h 24m (+38%)",
            "Reading: kept 1 of 5 this week.",
            "## 2026-12-15\ntired",
            "rules",
        ] {
            assert!(p.contains(s), "{s}");
        }
    }

    #[test]
    fn prompt_includes_about_me_when_given() {
        let p = prompt(&[], &[], "j", Some("I am Gang."));
        assert!(p.contains("About the person, in their own words:\nI am Gang."));
        assert!(p.find("About the person").unwrap() < p.find("Numbers:").unwrap());
    }

    #[test]
    fn summary_sends_about_me_to_the_model() {
        let t = tempdir().unwrap();
        fs::write(rules_path(t.path()), "# About me\nI am Gang.\n").unwrap();
        summary_in(t.path(), mon(), vec![], vec![], false, |p| {
            assert!(p.contains("About the person, in their own words:\n# About me\nI am Gang."));
            Ok(ANS.into())
        })
        .unwrap();
        let t = tempdir().unwrap();
        summary_in(t.path(), mon(), vec![], vec![], false, |p| {
            assert!(!p.contains("About the person"));
            Ok(ANS.into())
        })
        .unwrap();
    }

    #[test]
    fn summary_saves_then_reuses() {
        let t = tempdir().unwrap();
        let n = summary_in(t.path(), mon(), vec!["n1".into()], vec![], false, |_| {
            Ok(ANS.into())
        })
        .unwrap();
        assert_eq!(n.week, "2026-W51");
        assert_eq!(n.numbers, vec!["n1"]);
        assert!(t.path().join("Reviews/2026-W51.md").exists());
        let again = summary_in(t.path(), mon(), vec![], vec![], false, |_| {
            panic!("no call")
        })
        .unwrap();
        assert_eq!(again, n);
    }

    #[test]
    fn ask_errors_map_to_hints_and_write_nothing() {
        let t = tempdir().unwrap();
        let e = summary_in(t.path(), mon(), vec![], vec![], false, |_| {
            Err(AskError::NotRunning)
        });
        assert_eq!(e.unwrap_err(), START_OLLAMA);
        let e = summary_in(t.path(), mon(), vec![], vec![], false, |_| {
            Err(AskError::NoModel)
        });
        assert_eq!(e.unwrap_err(), PULL_MODEL);
        assert!(!t.path().join("Reviews").exists());
    }

    #[test]
    fn regenerate_keeps_dismissed_and_skips_it() {
        let t = tempdir().unwrap();
        let nd = notes_of(&t);
        summary_in(&nd, mon(), vec![], vec![], false, |_| Ok(ANS.into())).unwrap();
        rule_in(&nd, mon(), "Stop at 11", false).unwrap();
        let n = summary_in(&nd, mon(), vec![], vec![], true, |_| Ok(ANS.into())).unwrap();
        assert_eq!(n.dismissed, vec!["Stop at 11"]);
        assert!(n.rules.iter().all(|r| r.rule != "Stop at 11"));
        assert_eq!(n.rules.len(), 1);
    }

    #[test]
    fn add_rule_writes_about_me() {
        let t = tempdir().unwrap();
        let nd = notes_of(&t);
        summary_in(&nd, mon(), vec![], vec![], false, |_| Ok(ANS.into())).unwrap();
        let n = rule_in(&nd, mon(), "Stop at 11", true).unwrap();
        assert_eq!(n.added, vec!["Stop at 11"]);
        assert_eq!(n.rules.len(), 1);
        assert!(rules_path(&nd).ends_with("About me.md"));
        let rules = fs::read_to_string(rules_path(&nd)).unwrap();
        assert_eq!(rules, "# About me\n\n## My rules\n\n- Stop at 11 (from 2026-W51)\n");
        assert!(rule_in(&nd, mon(), "Nope", true).is_err());
        assert_eq!(fs::read_to_string(rules_path(&nd)).unwrap(), rules);
    }

    #[test]
    fn add_rule_goes_under_my_rules_and_keeps_the_rest() {
        let t = tempdir().unwrap();
        let nd = notes_of(&t);
        summary_in(&nd, mon(), vec![], vec![], false, |_| Ok(ANS.into())).unwrap();
        let before = "# About me\n\nI lift.\n\n## My rules\n\n- Old rule\n\n## How to talk to me\n\nShort.\n";
        fs::write(rules_path(&nd), before).unwrap();
        rule_in(&nd, mon(), "Stop at 11", true).unwrap();
        assert_eq!(
            fs::read_to_string(rules_path(&nd)).unwrap(),
            "# About me\n\nI lift.\n\n## My rules\n\n- Old rule\n- Stop at 11 (from 2026-W51)\n\n## How to talk to me\n\nShort.\n"
        );
    }

    #[test]
    fn add_rule_adds_heading_when_missing() {
        assert_eq!(
            add_rule_line("# About me\n\nI lift.", "- R (from W)"),
            "# About me\n\nI lift.\n\n## My rules\n\n- R (from W)\n"
        );
    }

    #[test]
    fn review_rule_keeps_version() {
        let t = tempdir().unwrap();
        let nd = notes_of(&t);
        summary_in(&nd, mon(), vec![], vec![], false, |_| Ok(ANS.into())).unwrap();
        fs::write(rules_path(&nd), "# About me\n").unwrap();
        rule_in(&nd, mon(), "Stop at 11", true).unwrap();
        let v = crate::history::list_in(&nd, &rules_path(&nd)).unwrap();
        assert_eq!(v.len(), 1);
        assert_eq!(v[0].who, "review");
        assert_eq!(
            crate::history::read_in(&nd, &rules_path(&nd), &v[0].id).unwrap(),
            "# About me\n"
        );
    }

    #[test]
    fn add_rule_twice_does_not_duplicate() {
        let t = tempdir().unwrap();
        let nd = notes_of(&t);
        summary_in(&nd, mon(), vec![], vec![], false, |_| Ok(ANS.into())).unwrap();
        // Simulate a failed note save after the rule was written: line already there.
        fs::write(
            rules_path(&nd),
            "# About me\n\n## My rules\n\n- Stop at 11 (from 2026-W51)\n",
        )
        .unwrap();
        rule_in(&nd, mon(), "Stop at 11", true).unwrap();
        let rules = fs::read_to_string(rules_path(&nd)).unwrap();
        assert_eq!(rules.matches("Stop at 11").count(), 1);
    }

    #[test]
    fn only_two_files_are_written() {
        fn walk(d: &Path, root: &Path, out: &mut Vec<String>) {
            for e in fs::read_dir(d).unwrap() {
                let p = e.unwrap().path();
                if p.is_dir() {
                    walk(&p, root, out);
                } else {
                    out.push(p.strip_prefix(root).unwrap().to_string_lossy().into_owned());
                }
            }
        }
        let t = tempdir().unwrap();
        let nd = notes_of(&t);
        summary_in(&nd, mon(), vec![], vec![], false, |_| Ok(ANS.into())).unwrap();
        rule_in(&nd, mon(), "Stop at 11", true).unwrap();
        let mut files = vec![];
        walk(&nd, &nd, &mut files);
        files.sort();
        assert_eq!(files, vec!["About me.md", "Reviews/2026-W51.md"]);
    }
}
