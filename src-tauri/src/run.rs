//! Run button: lists a project's runnable scripts. Reads only `package.json`, `Cargo.toml`
//! (root and one folder down), `Makefile` and top-level `*.sh`, and only inside a folder that
//! passed `validate_project_dir`. Returns names only; the command text is built in the UI.
//! No network.
use crate::paths::{data_dir, validate_project_dir};
use serde::Serialize;
use std::path::Path;

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Script {
    pub kind: &'static str,
    pub name: String,
    pub dir: String,
}

/// Names get typed into a shell, so anything outside `[A-Za-z0-9:_.-]+` is dropped.
fn safe(name: &str) -> bool {
    !name.is_empty()
        && !name.starts_with('-')
        && name
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, ':' | '_' | '.' | '-'))
}

fn push(out: &mut Vec<Script>, kind: &'static str, name: &str, dir: &str) {
    if safe(name) {
        out.push(Script {
            kind,
            name: name.into(),
            dir: dir.into(),
        });
    }
}

/// Regular file (not a symlink) of at most 1 MB, else `None`.
fn read_small(path: &Path) -> Option<String> {
    let m = std::fs::symlink_metadata(path).ok()?;
    if !m.is_file() || m.len() > 1_000_000 {
        return None;
    }
    std::fs::read_to_string(path).ok()
}

/// A real entry, not a symlink; `want_dir` picks folders vs files.
fn plain(path: &Path, want_dir: bool) -> bool {
    std::fs::symlink_metadata(path).is_ok_and(|m| if want_dir { m.is_dir() } else { m.is_file() })
}

fn cargo(out: &mut Vec<Script>, dir: &str) {
    for name in ["run", "build", "test"] {
        push(out, "cargo", name, dir);
    }
}

pub fn scan(root: &Path) -> Vec<Script> {
    let mut out = Vec::new();

    // Broken JSON, no `scripts`, or non-string values give an empty or partial list.
    if let Some(v) = read_small(&root.join("package.json"))
        .and_then(|s| serde_json::from_str::<serde_json::Value>(&s).ok())
    {
        let kind = if root.join("pnpm-lock.yaml").exists() {
            "pnpm"
        } else if root.join("yarn.lock").exists() {
            "yarn"
        } else {
            "npm"
        };
        if let Some(scripts) = v.get("scripts").and_then(|s| s.as_object()) {
            for (name, cmd) in scripts {
                if cmd.is_string() {
                    push(&mut out, kind, name, "");
                }
            }
        }
    }

    if plain(&root.join("Cargo.toml"), false) {
        cargo(&mut out, "");
    }
    let mut subs: Vec<_> = std::fs::read_dir(root)
        .into_iter()
        .flatten()
        .flatten()
        .filter(|e| plain(&e.path(), true) && plain(&e.path().join("Cargo.toml"), false))
        .filter_map(|e| e.file_name().into_string().ok())
        .filter(|n| safe(n) && !n.starts_with('.'))
        .collect();
    subs.sort();
    for d in subs {
        cargo(&mut out, &d);
    }

    // Targets only: `name:` at line start; skips `.PHONY`, `%` patterns, `:=` vars, recipes.
    if let Some(text) = read_small(&root.join("Makefile")) {
        for line in text.lines() {
            let Some((name, rest)) = line.split_once(':') else {
                continue;
            };
            if !rest.starts_with('=') && !name.starts_with('.') {
                push(&mut out, "make", name, "");
            }
        }
    }

    let mut sh: Vec<_> = std::fs::read_dir(root)
        .into_iter()
        .flatten()
        .flatten()
        .filter(|e| plain(&e.path(), false))
        .filter_map(|e| e.file_name().into_string().ok())
        .filter(|n| n.ends_with(".sh"))
        .collect();
    sh.sort();
    for n in sh {
        push(&mut out, "sh", &n, "");
    }
    out
}

fn scripts_in(root: &Path, home: &Path, data: &Path) -> Result<Vec<Script>, String> {
    let root = validate_project_dir(root, home, data).map_err(|e| e.to_string())?;
    Ok(scan(&root))
}

#[tauri::command]
pub fn run_scripts(root: String) -> Result<Vec<Script>, String> {
    let home = std::env::var_os("HOME").ok_or("HOME is not set")?;
    scripts_in(Path::new(&root), Path::new(&home), &data_dir())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn names(v: &[Script]) -> Vec<(&str, &str, &str)> {
        v.iter()
            .map(|s| (s.kind, s.name.as_str(), s.dir.as_str()))
            .collect()
    }

    #[test]
    fn package_json_scripts_use_lockfile_runner() {
        for (lock, kind) in [
            ("pnpm-lock.yaml", "pnpm"),
            ("yarn.lock", "yarn"),
            ("", "npm"),
        ] {
            let t = tempfile::tempdir().unwrap();
            fs::write(
                t.path().join("package.json"),
                r#"{"scripts":{"dev":"vite","n":1}}"#,
            )
            .unwrap();
            if !lock.is_empty() {
                fs::write(t.path().join(lock), "").unwrap();
            }
            assert_eq!(names(&scan(t.path())), vec![(kind, "dev", "")]);
        }
    }

    #[test]
    fn broken_package_json_is_empty() {
        let t = tempfile::tempdir().unwrap();
        fs::write(t.path().join("package.json"), "{ nope").unwrap();
        assert!(scan(t.path()).is_empty());
        fs::write(t.path().join("package.json"), r#"{"name":"x"}"#).unwrap();
        assert!(scan(t.path()).is_empty());
    }

    #[test]
    fn cargo_root_and_one_level_down() {
        let t = tempfile::tempdir().unwrap();
        fs::write(t.path().join("Cargo.toml"), "").unwrap();
        fs::create_dir(t.path().join("src-tauri")).unwrap();
        fs::write(t.path().join("src-tauri/Cargo.toml"), "").unwrap();
        let got = scan(t.path());
        assert_eq!(got.len(), 6);
        assert_eq!(names(&got)[0], ("cargo", "run", ""));
        assert_eq!(names(&got)[3], ("cargo", "run", "src-tauri"));
    }

    #[test]
    fn makefile_targets_skip_phony_patterns_vars() {
        let t = tempfile::tempdir().unwrap();
        fs::write(
            t.path().join("Makefile"),
            ".PHONY: all\nCC := gcc\n%.o: %.c\nall: build\n\techo hi\nbuild:\n",
        )
        .unwrap();
        assert_eq!(
            names(&scan(t.path())),
            vec![("make", "all", ""), ("make", "build", "")]
        );
    }

    #[test]
    fn top_level_sh_only() {
        let t = tempfile::tempdir().unwrap();
        fs::write(t.path().join("go.sh"), "").unwrap();
        fs::write(t.path().join("notes.txt"), "").unwrap();
        fs::create_dir(t.path().join("sub")).unwrap();
        fs::write(t.path().join("sub/deep.sh"), "").unwrap();
        assert_eq!(names(&scan(t.path())), vec![("sh", "go.sh", "")]);
    }

    #[test]
    fn unsafe_names_dropped() {
        let t = tempfile::tempdir().unwrap();
        fs::write(
            t.path().join("package.json"),
            r#"{"scripts":{"a;rm -rf ~":"x","a b":"x","-rf":"x","$(x)":"x","ok:1":"x"}}"#,
        )
        .unwrap();
        fs::write(t.path().join("Makefile"), "bad name:\nok:\n").unwrap();
        assert_eq!(
            names(&scan(t.path())),
            vec![("npm", "ok:1", ""), ("make", "ok", "")]
        );
    }

    #[test]
    fn refuses_data_folder() {
        let t = tempfile::tempdir().unwrap();
        let (home, data) = (t.path().join("home"), t.path().join("data"));
        fs::create_dir_all(&home).unwrap();
        fs::create_dir_all(&data).unwrap();
        fs::write(data.join("package.json"), r#"{"scripts":{"x":"y"}}"#).unwrap();
        assert!(scripts_in(&data, &home, &data).is_err());
        fs::create_dir(data.join("sub")).unwrap();
        assert!(scripts_in(&data.join("sub"), &home, &data).is_err());
    }

    #[test]
    fn symlinked_and_oversized_files_skipped() {
        let t = tempfile::tempdir().unwrap();
        let r = t.path().join("proj");
        let other = t.path().join("other");
        fs::create_dir_all(&r).unwrap();
        fs::create_dir_all(&other).unwrap();
        fs::write(other.join("package.json"), r#"{"scripts":{"x":"y"}}"#).unwrap();
        std::os::unix::fs::symlink(other.join("package.json"), r.join("package.json")).unwrap();
        fs::write(r.join("Makefile"), format!("a:\n{}", "#".repeat(1_100_000))).unwrap();
        fs::write(other.join("t.sh"), "").unwrap();
        std::os::unix::fs::symlink(other.join("t.sh"), r.join("t.sh")).unwrap();
        fs::write(other.join("Cargo.toml"), "").unwrap();
        std::os::unix::fs::symlink(&other, r.join("linked")).unwrap();
        assert!(scan(&r).is_empty());
    }
}
