//! File-name search under the notes and open project folders, and text search in project files.
//! Privacy-critical: the notes root passes `PathGuard::check`; project roots pass
//! `validate_project_dir` (outside the data folder). Notes contents are never read here.
use crate::notes::HIDDEN_DIRS;
use crate::paths::{PathError, PathGuard, data_dir, notes_dir, validate_project_dir};
use crate::state::AppState;
use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};
use tauri::State;

/// ponytail: a huge folder returns only its first 20 000 files (in directory order);
/// raise it or add a server-side query if that ever bites.
const MAX_FILES: usize = 20_000;

#[derive(Serialize, Debug)]
pub struct FileHit {
    pub path: String,
    pub rel: String,
    pub root: &'static str,
    /// The folder `rel` is relative to: the notes folder or a project folder.
    pub base: String,
}

fn walk(
    root: &Path,
    dir: &Path,
    label: &'static str,
    cap: usize,
    out: &mut Vec<FileHit>,
) -> Result<(), PathError> {
    for e in fs::read_dir(dir)? {
        if out.len() >= cap {
            return Ok(());
        }
        let e = e?;
        let md = e.metadata()?; // does not follow symlinks: they are neither dirs nor files here
        let p = e.path();
        if md.is_dir() {
            if !HIDDEN_DIRS.contains(&e.file_name().to_string_lossy().as_ref()) {
                // An unreadable subfolder is skipped; it must not break the whole search.
                let _ = walk(root, &p, label, cap, out);
            }
        } else if md.is_file() {
            let rel = p.strip_prefix(root).unwrap_or(&p);
            out.push(FileHit {
                path: p.to_string_lossy().into_owned(),
                rel: rel
                    .components()
                    .map(|c| c.as_os_str().to_string_lossy())
                    .collect::<Vec<_>>()
                    .join("/"),
                root: label,
                base: root.to_string_lossy().into_owned(),
            });
        }
    }
    Ok(())
}

/// The open projects the UI names, each passed through `validate_project_dir` (the check
/// `set_project_dir` uses), so the UI reaches no folder it could not already open.
/// A folder that fails the check (gone, home, the data folder, …) is skipped.
pub fn project_roots(paths: &[String], home: &Path, data: &Path) -> Vec<PathBuf> {
    let mut out: Vec<PathBuf> = Vec::new();
    for p in paths {
        if let Ok(dir) = validate_project_dir(Path::new(p), home, data)
            && !out.contains(&dir)
        {
            out.push(dir);
        }
    }
    out
}

fn home() -> Result<PathBuf, PathError> {
    std::env::var_os("HOME")
        .map(PathBuf::from)
        .ok_or_else(|| PathError::Io("HOME is not set".into()))
}

/// `projects` must come from `project_roots`.
pub fn list_files_in(
    guard: &PathGuard,
    notes: &Path,
    projects: &[PathBuf],
    cap: usize,
) -> Result<Vec<FileHit>, PathError> {
    let mut out = Vec::new();
    let notes = guard.check(notes)?;
    walk(&notes, &notes, "notes", cap, &mut out)?;
    for project in projects {
        // One unreadable project must not hide the others.
        let _ = walk(project, project, "project", cap, &mut out);
    }
    Ok(out)
}

#[tauri::command]
pub async fn list_files(
    state: State<'_, AppState>,
    projects: Vec<String>,
) -> Result<Vec<FileHit>, PathError> {
    let guard = state.guard()?;
    let home = home()?;
    // Off the main thread: it walks every open project.
    tauri::async_runtime::spawn_blocking(move || {
        let roots = project_roots(&projects, &home, &data_dir());
        list_files_in(&guard, &notes_dir(), &roots, MAX_FILES)
    })
    .await
    .map_err(|e| PathError::Io(e.to_string()))?
}

const MAX_CODE_HITS: usize = 300;
const MAX_CODE_FILE: u64 = 1024 * 1024;
const MAX_LINE_CHARS: usize = 200;

#[derive(Serialize, Debug)]
pub struct CodeHit {
    pub path: String,
    pub rel: String,
    pub base: String,
    /// 1-based.
    pub line: usize,
    /// The line without leading spaces, at most `MAX_LINE_CHARS` characters.
    pub text: String,
}

/// Plain-text, case-insensitive search of file contents under `projects` (from `project_roots`).
/// Skips big, binary and non-UTF-8 files.
/// ponytail: reads every file on each query (no index); add one if big projects feel slow.
pub fn search_code_in(projects: &[PathBuf], query: &str, cap: usize) -> Vec<CodeHit> {
    let q = query.trim().to_lowercase();
    let mut out = Vec::new();
    if q.chars().count() < 2 {
        return out;
    }
    let mut files = Vec::new();
    for project in projects {
        let _ = walk(project, project, "project", MAX_FILES, &mut files);
    }
    for f in files {
        let fits = fs::metadata(&f.path).is_ok_and(|m| m.len() <= MAX_CODE_FILE);
        let Some(text) = fits
            .then(|| fs::read(&f.path).ok())
            .flatten()
            .filter(|b| !b.contains(&0))
            .and_then(|b| String::from_utf8(b).ok())
        else {
            continue;
        };
        for (i, line) in text.lines().enumerate() {
            if line.to_lowercase().contains(&q) {
                out.push(CodeHit {
                    path: f.path.clone(),
                    rel: f.rel.clone(),
                    base: f.base.clone(),
                    line: i + 1,
                    text: line.trim_start().chars().take(MAX_LINE_CHARS).collect(),
                });
                if out.len() >= cap {
                    return out;
                }
            }
        }
    }
    out
}

#[tauri::command]
pub async fn search_code(projects: Vec<String>, query: String) -> Result<Vec<CodeHit>, PathError> {
    let roots = project_roots(&projects, &home()?, &data_dir());
    tauri::async_runtime::spawn_blocking(move || search_code_in(&roots, &query, MAX_CODE_HITS))
        .await
        .map_err(|e| PathError::Io(e.to_string()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    fn setup() -> (tempfile::TempDir, PathBuf, PathBuf, PathGuard) {
        let t = tempfile::tempdir().unwrap();
        let notes = t.path().join("notes");
        let proj = t.path().join("proj");
        fs::create_dir_all(&notes).unwrap();
        fs::create_dir_all(&proj).unwrap();
        let (notes, proj) = (notes.canonicalize().unwrap(), proj.canonicalize().unwrap());
        let g = PathGuard::new(vec![notes.clone(), proj.clone()]);
        (t, notes, proj, g)
    }

    fn rels(hits: &[FileHit], root: &str) -> Vec<String> {
        let mut v: Vec<_> = hits
            .iter()
            .filter(|h| h.root == root)
            .map(|h| h.rel.clone())
            .collect();
        v.sort();
        v
    }

    #[test]
    fn lists_both_roots_with_labels_and_forward_slash_rel() {
        let (_t, n, p, g) = setup();
        fs::create_dir_all(n.join("daily")).unwrap();
        fs::write(n.join("daily/a.md"), "").unwrap();
        fs::create_dir_all(p.join("src/ui")).unwrap();
        fs::write(p.join("src/ui/Shell.tsx"), "").unwrap();
        fs::write(p.join("README"), "").unwrap();
        let hits = list_files_in(&g, &n, std::slice::from_ref(&p), 100).unwrap();
        assert_eq!(rels(&hits, "notes"), ["daily/a.md"]);
        assert_eq!(rels(&hits, "project"), ["README", "src/ui/Shell.tsx"]);
        let h = hits.iter().find(|h| h.rel == "src/ui/Shell.tsx").unwrap();
        assert_eq!(h.path, p.join("src/ui/Shell.tsx").to_string_lossy());
    }

    #[test]
    fn no_project_lists_notes_only() {
        let (_t, n, p, g) = setup();
        fs::write(n.join("a.md"), "").unwrap();
        fs::write(p.join("b.rs"), "").unwrap();
        let hits = list_files_in(&g, &n, &[], 100).unwrap();
        assert_eq!(rels(&hits, "notes"), ["a.md"]);
        assert!(hits.iter().all(|h| h.root == "notes"));
    }

    #[test]
    fn skips_noise_dirs() {
        let (_t, n, p, g) = setup();
        for d in [".git", "node_modules", "target"] {
            fs::create_dir_all(p.join("pkg").join(d)).unwrap();
            fs::write(p.join("pkg").join(d).join("x.txt"), "").unwrap();
        }
        fs::write(p.join("pkg/keep.txt"), "").unwrap();
        let hits = list_files_in(&g, &n, std::slice::from_ref(&p), 100).unwrap();
        assert_eq!(rels(&hits, "project"), ["pkg/keep.txt"]);
    }

    #[test]
    fn does_not_follow_symlinks() {
        let (t, n, p, g) = setup();
        let outside = t.path().join("outside");
        fs::create_dir_all(&outside).unwrap();
        fs::write(outside.join("secret.txt"), "").unwrap();
        std::os::unix::fs::symlink(&outside, p.join("linkdir")).unwrap();
        std::os::unix::fs::symlink(outside.join("secret.txt"), p.join("linkfile")).unwrap();
        fs::write(p.join("real.txt"), "").unwrap();
        let hits = list_files_in(&g, &n, std::slice::from_ref(&p), 100).unwrap();
        assert_eq!(rels(&hits, "project"), ["real.txt"]);
    }

    #[test]
    fn respects_the_cap() {
        let (_t, n, p, g) = setup();
        for i in 0..10 {
            fs::write(p.join(format!("f{i}.txt")), "").unwrap();
            fs::write(n.join(format!("n{i}.md")), "").unwrap();
        }
        assert_eq!(
            list_files_in(&g, &n, std::slice::from_ref(&p), 5)
                .unwrap()
                .len(),
            5
        );
    }

    #[test]
    fn rejects_a_notes_root_outside_the_guard() {
        let (t, _n, p, g) = setup();
        let other = t.path().join("other");
        fs::create_dir_all(&other).unwrap();
        assert!(matches!(
            list_files_in(&g, &other, &[p], 100),
            Err(PathError::OutsideAllowed)
        ));
    }

    #[test]
    fn lists_every_project_with_its_base() {
        let (t, n, p, g) = setup();
        fs::create_dir_all(t.path().join("q")).unwrap();
        let q = t.path().join("q").canonicalize().unwrap();
        fs::write(p.join("a.rs"), "").unwrap();
        fs::write(q.join("b.rs"), "").unwrap();
        let hits = list_files_in(&g, &n, &[p.clone(), q.clone()], 100).unwrap();
        assert_eq!(rels(&hits, "project"), ["a.rs", "b.rs"]);
        let b = hits.iter().find(|h| h.rel == "b.rs").unwrap();
        assert_eq!(b.base, q.to_string_lossy());
    }

    #[test]
    fn project_roots_skip_home_data_missing_and_duplicates() {
        let t = tempfile::tempdir().unwrap();
        let home = t.path().canonicalize().unwrap();
        let data = home.join("data");
        let proj = home.join("proj");
        fs::create_dir_all(data.join("notes")).unwrap();
        fs::create_dir_all(&proj).unwrap();
        let s = |p: &Path| p.to_string_lossy().into_owned();
        let asked = [
            s(&proj),
            s(&proj),
            s(&home),
            s(&data),
            s(&data.join("notes")),
            s(&home.join("gone")),
        ];
        assert_eq!(project_roots(&asked, &home, &data), [proj]);
    }

    #[test]
    fn search_code_finds_lines_case_insensitive() {
        let (_t, _n, p, _g) = setup();
        fs::create_dir_all(p.join("src")).unwrap();
        fs::write(
            p.join("src/a.ts"),
            "one\n    const x = useState();\nUSESTATE again\n",
        )
        .unwrap();
        fs::write(p.join("b.ts"), "nothing here").unwrap();
        let hits = search_code_in(std::slice::from_ref(&p), "usestate", 100);
        let got: Vec<_> = hits
            .iter()
            .map(|h| (h.rel.as_str(), h.line, h.text.as_str()))
            .collect();
        assert_eq!(
            got,
            [
                ("src/a.ts", 2, "const x = useState();"),
                ("src/a.ts", 3, "USESTATE again")
            ]
        );
        assert_eq!(hits[0].base, p.to_string_lossy());
    }

    #[test]
    fn search_code_skips_binary_big_noise_and_short_queries() {
        let (_t, _n, p, _g) = setup();
        fs::write(p.join("bin.dat"), b"needle\0").unwrap();
        fs::write(p.join("latin1.txt"), b"needle \xff").unwrap();
        let big = format!("needle\n{}", "x".repeat(MAX_CODE_FILE as usize));
        fs::write(p.join("big.txt"), big).unwrap();
        fs::create_dir_all(p.join("node_modules")).unwrap();
        fs::write(p.join("node_modules/m.js"), "needle").unwrap();
        fs::write(p.join("ok.txt"), "a needle").unwrap();
        let rels: Vec<_> = search_code_in(std::slice::from_ref(&p), "needle", 100)
            .into_iter()
            .map(|h| h.rel)
            .collect();
        assert_eq!(rels, ["ok.txt"]);
        assert!(search_code_in(std::slice::from_ref(&p), " n ", 100).is_empty());
    }

    #[test]
    fn search_code_respects_the_cap_and_line_length() {
        let (_t, _n, p, _g) = setup();
        let long = "z".repeat(500);
        fs::write(p.join("a.txt"), format!("{long}\n").repeat(10)).unwrap();
        let hits = search_code_in(&[p], "zz", 4);
        assert_eq!(hits.len(), 4);
        assert_eq!(hits[0].text.chars().count(), MAX_LINE_CHARS);
    }

    #[test]
    fn search_code_does_not_follow_symlinks() {
        let (t, _n, p, _g) = setup();
        let outside = t.path().join("outside");
        fs::create_dir_all(&outside).unwrap();
        fs::write(outside.join("secret.txt"), "needle").unwrap();
        std::os::unix::fs::symlink(&outside, p.join("linkdir")).unwrap();
        std::os::unix::fs::symlink(outside.join("secret.txt"), p.join("linkfile")).unwrap();
        assert!(search_code_in(&[p], "needle", 100).is_empty());
    }
}
