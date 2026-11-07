//! Data folder location and the path guard. Privacy-critical: every file
//! command must pass paths through `PathGuard::check` first.
use std::io;
use std::path::{Path, PathBuf};

#[derive(Debug, thiserror::Error, serde::Serialize)]
pub enum PathError {
    #[error("path is outside the allowed folders")]
    OutsideAllowed,
    #[error("forbidden: {0}")]
    Forbidden(String),
    #[error("io error: {0}")]
    Io(String),
    #[error("not found")]
    NotFound,
}

impl From<io::Error> for PathError {
    fn from(e: io::Error) -> Self {
        PathError::Io(e.to_string())
    }
}

pub fn data_dir() -> PathBuf {
    PathBuf::from(std::env::var_os("HOME").expect("HOME is not set")).join("big-app-data")
}

pub fn notes_dir() -> PathBuf {
    data_dir().join("notes")
}

pub fn ensure_data_dirs(data: &Path) -> io::Result<()> {
    std::fs::create_dir_all(data.join("notes/daily"))
}

pub struct PathGuard {
    roots: Vec<PathBuf>,
}

impl PathGuard {
    /// Roots that cannot be canonicalized (e.g. missing) are dropped, so they allow nothing.
    pub fn new(roots: Vec<PathBuf>) -> Self {
        let roots = roots.iter().filter_map(|r| r.canonicalize().ok()).collect();
        Self { roots }
    }

    /// Returns the canonical path (nearest existing ancestor canonicalized,
    /// remainder re-appended) if it lies inside a root.
    pub fn check(&self, p: &Path) -> Result<PathBuf, PathError> {
        let mut base = p.to_path_buf();
        let mut rest = Vec::new();
        let canon = loop {
            match base.canonicalize() {
                Ok(c) => break c,
                Err(e) if e.kind() == io::ErrorKind::NotFound => {
                    // A dangling symlink would be followed on write: refuse.
                    if base.symlink_metadata().is_ok() {
                        return Err(PathError::OutsideAllowed);
                    }
                    // No file name (`..`, root, empty) means an unresolvable remainder.
                    let name = base
                        .file_name()
                        .ok_or(PathError::OutsideAllowed)?
                        .to_owned();
                    rest.push(name);
                    base.pop();
                }
                Err(e) => return Err(e.into()),
            }
        };
        let full = rest.iter().rev().fold(canon, |acc, n| acc.join(n));
        if self.roots.iter().any(|r| full.starts_with(r)) {
            Ok(full)
        } else {
            Err(PathError::OutsideAllowed)
        }
    }
}

/// A terminal's working directory must not be `/`, home, the data folder,
/// inside it, or any ancestor of it (invariant 7).
pub fn validate_project_dir(dir: &Path, home: &Path, data: &Path) -> Result<PathBuf, PathError> {
    let dir = dir.canonicalize()?;
    let home = home.canonicalize()?;
    let data = data.canonicalize().unwrap_or_else(|_| data.to_path_buf());
    let bad = |why: &str| Err(PathError::Forbidden(why.to_string()));
    if dir == Path::new("/") {
        return bad("the filesystem root is not a project folder");
    }
    if dir == home {
        return bad("the home folder is not a project folder");
    }
    if dir == data {
        return bad("the data folder is not a project folder");
    }
    if dir.starts_with(&data) {
        return bad("folders inside the data folder are not project folders");
    }
    if data.starts_with(&dir) {
        return bad("a folder that contains the data folder is not a project folder");
    }
    Ok(dir)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::os::unix::fs::symlink;

    fn guard() -> (tempfile::TempDir, PathGuard) {
        let t = tempfile::tempdir().unwrap();
        let root = t.path().join("notes");
        fs::create_dir_all(&root).unwrap();
        let g = PathGuard::new(vec![root]);
        (t, g)
    }

    #[test]
    fn check_allows_file_inside_root() {
        let (t, g) = guard();
        let f = t.path().join("notes/a.md");
        fs::write(&f, "x").unwrap();
        assert_eq!(g.check(&f).unwrap(), f.canonicalize().unwrap());
    }

    #[test]
    fn check_allows_new_file_inside_root() {
        let (t, g) = guard();
        let f = t.path().join("notes/new.md");
        let got = g.check(&f).unwrap();
        assert_eq!(
            got,
            t.path()
                .join("notes")
                .canonicalize()
                .unwrap()
                .join("new.md")
        );
    }

    #[test]
    fn check_rejects_outside_root() {
        let (t, g) = guard();
        assert!(matches!(
            g.check(&t.path().join("other.md")),
            Err(PathError::OutsideAllowed)
        ));
    }

    #[test]
    fn check_rejects_dotdot_escape() {
        let (t, g) = guard();
        let p = t.path().join("notes/../../etc/passwd");
        assert!(matches!(g.check(&p), Err(PathError::OutsideAllowed)));
    }

    #[test]
    fn check_rejects_dotdot_in_nonexistent_remainder() {
        let (t, g) = guard();
        let p = t.path().join("notes/nope/../x.md");
        assert!(g.check(&p).is_err());
    }

    #[test]
    fn check_rejects_symlink_escape() {
        let (t, g) = guard();
        let outside = t.path().join("outside");
        fs::create_dir_all(&outside).unwrap();
        symlink(&outside, t.path().join("notes/link")).unwrap();
        assert!(matches!(
            g.check(&t.path().join("notes/link/x.md")),
            Err(PathError::OutsideAllowed)
        ));
    }

    #[test]
    fn check_rejects_sibling_with_root_as_prefix() {
        let (t, g) = guard();
        let sibling = t.path().join("notes2");
        fs::create_dir_all(&sibling).unwrap();
        let f = sibling.join("a.md");
        fs::write(&f, "x").unwrap();
        assert!(matches!(g.check(&f), Err(PathError::OutsideAllowed)));
        assert!(matches!(g.check(&sibling), Err(PathError::OutsideAllowed)));
    }

    struct Layout {
        _t: tempfile::TempDir,
        home: PathBuf,
        data: PathBuf,
    }

    fn layout() -> Layout {
        let t = tempfile::tempdir().unwrap();
        let home = t.path().join("home");
        let data = home.join("projects/big-app-data");
        fs::create_dir_all(data.join("notes")).unwrap();
        fs::create_dir_all(home.join("projects/app")).unwrap();
        fs::create_dir_all(home.join("code/app")).unwrap();
        let home = home.canonicalize().unwrap();
        let data = data.canonicalize().unwrap();
        Layout { _t: t, home, data }
    }

    fn forbidden(r: Result<PathBuf, PathError>) -> bool {
        matches!(r, Err(PathError::Forbidden(_)))
    }

    #[test]
    fn project_dir_rejects_root_slash() {
        let l = layout();
        assert!(forbidden(validate_project_dir(
            Path::new("/"),
            &l.home,
            &l.data
        )));
    }

    #[test]
    fn project_dir_rejects_home() {
        let l = layout();
        assert!(forbidden(validate_project_dir(&l.home, &l.home, &l.data)));
    }

    #[test]
    fn project_dir_rejects_data_dir() {
        let l = layout();
        assert!(forbidden(validate_project_dir(&l.data, &l.home, &l.data)));
    }

    #[test]
    fn project_dir_rejects_inside_data_dir() {
        let l = layout();
        assert!(forbidden(validate_project_dir(
            &l.data.join("notes"),
            &l.home,
            &l.data
        )));
    }

    #[test]
    fn project_dir_rejects_parent_of_data_dir() {
        let l = layout();
        assert!(forbidden(validate_project_dir(
            &l.home.join("projects"),
            &l.home,
            &l.data
        )));
    }

    #[test]
    fn project_dir_rejects_nonexistent() {
        let l = layout();
        assert!(matches!(
            validate_project_dir(&l.home.join("nope"), &l.home, &l.data),
            Err(PathError::Io(_))
        ));
    }

    #[test]
    fn project_dir_accepts_normal_project() {
        let l = layout();
        let p = l.home.join("code/app");
        assert_eq!(validate_project_dir(&p, &l.home, &l.data).unwrap(), p);
    }

    #[test]
    fn project_dir_sibling_of_data_dir_is_not_treated_as_inside_it() {
        let l = layout();
        let sibling = l.home.join("projects/big-app-data2");
        fs::create_dir_all(&sibling).unwrap();
        // Component-wise comparison: `big-app-data2` is not inside `big-app-data`.
        assert_eq!(
            validate_project_dir(&sibling, &l.home, &l.data).unwrap(),
            sibling.canonicalize().unwrap()
        );
    }

    #[test]
    fn ensure_data_dirs_creates_daily() {
        let t = tempfile::tempdir().unwrap();
        let data = t.path().join("big-app-data");
        ensure_data_dirs(&data).unwrap();
        assert!(data.join("notes/daily").is_dir());
    }
}
