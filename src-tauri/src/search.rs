//! File-name search: lists file paths (never contents) under the notes and project folders.
//! Privacy-critical: both roots pass through `PathGuard::check`.
use crate::notes::HIDDEN_DIRS;
use crate::paths::{PathError, PathGuard, notes_dir};
use crate::state::AppState;
use serde::Serialize;
use std::fs;
use std::path::Path;
use tauri::State;

/// ponytail: a huge folder returns only its first 20 000 files (in directory order);
/// raise it or add a server-side query if that ever bites.
const MAX_FILES: usize = 20_000;

#[derive(Serialize, Debug)]
pub struct FileHit {
    pub path: String,
    pub rel: String,
    pub root: &'static str,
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
            });
        }
    }
    Ok(())
}

pub fn list_files_in(
    guard: &PathGuard,
    notes: &Path,
    project: Option<&Path>,
    cap: usize,
) -> Result<Vec<FileHit>, PathError> {
    let mut out = Vec::new();
    let notes = guard.check(notes)?;
    walk(&notes, &notes, "notes", cap, &mut out)?;
    if let Some(project) = project {
        let project = guard.check(project)?;
        walk(&project, &project, "project", cap, &mut out)?;
    }
    Ok(out)
}

#[tauri::command]
pub fn list_files(state: State<AppState>) -> Result<Vec<FileHit>, PathError> {
    let project = state
        .settings
        .lock()
        .map_err(|_| PathError::Io("settings lock poisoned".into()))?
        .project_dir
        .clone();
    list_files_in(&state.guard()?, &notes_dir(), project.as_deref(), MAX_FILES)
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
        let hits = list_files_in(&g, &n, Some(&p), 100).unwrap();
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
        let hits = list_files_in(&g, &n, None, 100).unwrap();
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
        let hits = list_files_in(&g, &n, Some(&p), 100).unwrap();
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
        let hits = list_files_in(&g, &n, Some(&p), 100).unwrap();
        assert_eq!(rels(&hits, "project"), ["real.txt"]);
    }

    #[test]
    fn respects_the_cap() {
        let (_t, n, p, g) = setup();
        for i in 0..10 {
            fs::write(p.join(format!("f{i}.txt")), "").unwrap();
            fs::write(n.join(format!("n{i}.md")), "").unwrap();
        }
        assert_eq!(list_files_in(&g, &n, Some(&p), 5).unwrap().len(), 5);
    }

    #[test]
    fn rejects_a_root_outside_the_guard() {
        let (t, n, _p, g) = setup();
        let other = t.path().join("other");
        fs::create_dir_all(&other).unwrap();
        assert!(matches!(
            list_files_in(&g, &n, Some(&other), 100),
            Err(PathError::OutsideAllowed)
        ));
    }
}
