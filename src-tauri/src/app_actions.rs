//! The File/View menu actions, read from `src/actions.json` (shared with the UI).
//! `build.rs` runs `parse` too, so a malformed file fails the build.

use serde::Deserialize;
use std::collections::HashMap;

pub const SOURCE: &str = include_str!("../../src/actions.json");

#[derive(Deserialize)]
#[serde(untagged)]
pub enum Entry {
    Separator(String),
    Action(Action),
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Action {
    pub id: String,
    pub label: String,
    pub key: String,
    pub menu: Menu,
    #[serde(default)]
    pub same_as: Option<String>,
}

#[derive(Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Menu {
    File,
    View,
}

// The tray menu's ids; they must never reach the webview, so no action may use them.
const RESERVED: [&str; 4] = ["open", "capture", "launch", "quit"];

pub fn parse(src: &str) -> Result<Vec<Entry>, String> {
    let entries: Vec<Entry> =
        serde_json::from_str(src).map_err(|e| format!("actions.json: {e}"))?;
    check(&entries)?;
    Ok(entries)
}

pub fn check(entries: &[Entry]) -> Result<(), String> {
    let mut ids: HashMap<&str, &Action> = HashMap::new();
    let mut keys: Vec<&str> = Vec::new();
    for e in entries {
        match e {
            Entry::Separator(s) if s == "separator" => {}
            Entry::Separator(s) => return Err(format!("actions.json: bad separator {s:?}")),
            Entry::Action(a) => {
                if a.id.starts_with("browser-") || RESERVED.contains(&a.id.as_str()) {
                    return Err(format!("actions.json: reserved id {:?}", a.id));
                }
                if ids.insert(&a.id, a).is_some() {
                    return Err(format!("actions.json: duplicate id {:?}", a.id));
                }
                if keys.contains(&a.key.as_str()) {
                    return Err(format!("actions.json: duplicate key {:?}", a.key));
                }
                keys.push(&a.key);
            }
        }
    }
    for a in ids.values() {
        if let Some(t) = &a.same_as {
            match ids.get(t.as_str()) {
                None => return Err(format!("actions.json: {:?} same_as unknown {t:?}", a.id)),
                Some(t) if t.same_as.is_some() => {
                    return Err(format!("actions.json: {:?} same_as chains", a.id))
                }
                _ => {}
            }
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn act(id: &str, key: &str, extra: &str) -> String {
        format!(r#"{{"id":"{id}","label":"L","key":"{key}","menu":"view"{extra}}}"#)
    }

    #[test]
    fn real_file_is_valid() {
        let entries = parse(SOURCE).unwrap();
        let n = entries
            .iter()
            .filter(|e| matches!(e, Entry::Action(_)))
            .count();
        assert_eq!(n, 22);
    }

    #[test]
    fn rejects_bad_files() {
        let a = act("a", "K1", "");
        let bad = [
            format!("[{a},{}]", act("a", "K2", "")),
            format!("[{a},{}]", act("b", "K1", "")),
            format!("[{}]", act("b", "K2", r#","same_as":"nope""#)),
            format!(
                "[{a},{},{}]",
                act("b", "K2", r#","same_as":"a""#),
                act("c", "K3", r#","same_as":"b""#)
            ),
            format!("[{}]", act("browser-x", "K2", "")),
            format!("[{}]", act("quit", "K2", "")),
            format!("[{}]", act("open", "K2", "")),
            format!("[{}]", act("capture", "K2", "")),
            format!("[{}]", act("launch", "K2", "")),
            r#"["divider"]"#.to_string(),
            r#"[{"id":"a","label":"L","keys":"K","menu":"view"}]"#.to_string(),
            r#"[{"id":"a","label":"L","key":"K","menu":"edit"}]"#.to_string(),
        ];
        for b in &bad {
            assert!(parse(b).is_err(), "should reject: {b}");
        }
    }
}
