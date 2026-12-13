//! Read-only git reader for the Git panel. Privacy-critical: starts an outside program.
//! Only this file may start `git`; only the `SUBCOMMANDS` below may run (enforced by
//! `tests/privacy_config.rs`), plus the fixed read-only `CONFIG_QUERY` that `run` makes
//! first. None of them can reach a remote or change the repo.
use crate::paths::PathGuard;
use crate::state::AppState;
use serde::Serialize;
use std::collections::HashSet;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};
use tauri::State;

/// The allow-list. `run` refuses anything else.
const SUBCOMMANDS: &[&str] = &[
    "rev-parse",
    "symbolic-ref",
    "rev-list",
    "log",
    "for-each-ref",
    "worktree list",
    "check-ignore",
    "ls-files",
    "status",
];

/// Never `/usr/bin/git`: without the Command Line Tools it opens an install dialog.
const BINARIES: &[&str] = &[
    "/opt/homebrew/bin/git",
    "/usr/local/bin/git",
    "/Library/Developer/CommandLineTools/usr/bin/git",
    "/Applications/Xcode.app/Contents/Developer/usr/bin/git",
];
const NOT_INSTALLED: &str = "Git is not installed";
const UNTRUSTED_CONFIG: &str =
    "This repo's .git/config would make git run a program, so big-app won't run git here";
const TIMEOUT: Duration = Duration::from_secs(5);
const MAX_OUTPUT: usize = 4 * 1024 * 1024;
const DEFAULT_BRANCHES: &[&str] = &[
    "origin/dev",
    "origin/main",
    "origin/master",
    "main",
    "master",
];

#[derive(Debug, Serialize)]
pub struct Worktree {
    pub path: String,
    pub branch: Option<String>,
    pub current: bool,
}

#[derive(Debug, Serialize)]
pub struct GitStatus {
    pub branch: Option<String>,
    pub head: String,
    pub upstream: Option<String>,
    pub ahead: u32,
    pub behind: u32,
    pub on_branch: u32,
    pub worktrees: Vec<Worktree>,
}

#[derive(Debug, Serialize)]
pub struct Commit {
    pub hash: String,
    pub parents: Vec<String>,
    pub subject: String,
    pub author: String,
    pub time: i64,
    pub pushed: bool,
}

pub fn git_binary(exists: impl Fn(&Path) -> bool) -> Option<PathBuf> {
    BINARIES.iter().map(PathBuf::from).find(|p| exists(p))
}

pub fn log_limit(n: u32) -> u32 {
    n.clamp(1, 200)
}

pub fn parse_counts(s: &str) -> (u32, u32) {
    let mut it = s.split_whitespace().map(|n| n.parse().unwrap_or(0));
    (it.next().unwrap_or(0), it.next().unwrap_or(0))
}

fn same_path(a: &Path, b: &Path) -> bool {
    match (a.canonicalize(), b.canonicalize()) {
        (Ok(a), Ok(b)) => a == b,
        _ => a == b,
    }
}

pub fn parse_worktrees(porcelain: &str, top: &Path) -> Vec<Worktree> {
    porcelain
        .split("\n\n")
        .filter_map(|block| {
            let mut path = None;
            let mut branch = None;
            for line in block.lines() {
                if let Some(p) = line.strip_prefix("worktree ") {
                    path = Some(p.to_string());
                } else if let Some(b) = line.strip_prefix("branch ") {
                    branch = Some(b.strip_prefix("refs/heads/").unwrap_or(b).to_string());
                }
            }
            let path = path?;
            let current = same_path(Path::new(&path), top);
            Some(Worktree {
                path,
                branch,
                current,
            })
        })
        .collect()
}

/// Records of `%H%x00%P%x00%s%x00%an%x00%at%x1e`. `pushed` is filled in later.
pub fn parse_log(s: &str) -> Vec<Commit> {
    s.split('\x1e')
        .filter_map(|rec| {
            let f: Vec<&str> = rec.trim_start_matches('\n').split('\0').collect();
            if f.len() != 5 {
                return None;
            }
            Some(Commit {
                hash: f[0].to_string(),
                parents: f[1]
                    .split(' ')
                    .filter(|p| !p.is_empty())
                    .map(String::from)
                    .collect(),
                subject: f[2].to_string(),
                author: f[3].to_string(),
                time: f[4].trim().parse().ok()?,
                pushed: false,
            })
        })
        .collect()
}

fn locate() -> Option<PathBuf> {
    #[cfg(test)]
    if tests::NO_GIT.with(|c| c.get()) {
        return None;
    }
    git_binary(|p| p.is_file())
}

/// Fixed leading args: no pager, no fsmonitor daemon, no signature check (would start gpg),
/// and unquoted non-ASCII paths.
fn base_args() -> Vec<&'static str> {
    vec![
        "--no-pager",
        "-c",
        "core.fsmonitor=false",
        "-c",
        "log.showSignature=false",
        "-c",
        "core.quotePath=false",
    ]
}

/// Config keys that make our allow-listed subcommands start a program: `git status`
/// runs a filter driver on stat-dirty files. Pager and fsmonitor are overridden in
/// `base_args`; `GIT_OPTIONAL_LOCKS=0` keeps status from refreshing the index, so the
/// post-index-change hook never runs; status skips submodules, whose config this
/// check can't see. Editors, credentials and ssh never run for these commands.
// ponytail: re-check this list if SUBCOMMANDS grows (e.g. `diff` would add diff.*.textconv).
const COMMAND_KEYS: &str = r"^filter\..+\.(clean|smudge|process)$";

/// The one `git config` call allowed: list (never set) command-running keys with scopes.
const CONFIG_QUERY: [&str; 5] = [
    "--show-scope",
    "--includes",
    "--name-only",
    "--get-regexp",
    COMMAND_KEYS,
];

/// Repo-local config (a downloaded or cloned folder's `.git/config` and what it includes)
/// is untrusted: refuse it if it would make git run a program. User and system config is
/// the owner's own and stays trusted (git-lfs filters there keep working).
fn repo_config_trusted(repo: &Path) -> Result<(), String> {
    let (_, out) = exec(repo, "config", &CONFIG_QUERY)?; // exit 1 = no key matched
    if out
        .lines()
        .any(|l| l.starts_with("local\t") || l.starts_with("worktree\t"))
    {
        return Err(UNTRUSTED_CONFIG.into());
    }
    Ok(())
}

/// What app code calls: repo config checked first, then the allow-listed subcommand.
fn run(repo: &Path, sub: &str, args: &[&str]) -> Result<String, String> {
    repo_config_trusted(repo)?;
    match exec(repo, sub, args)? {
        (true, out) => Ok(out),
        (false, _) => Err(format!("git {sub} failed")),
    }
}

/// The single place git is started: `SUBCOMMANDS` or the fixed `CONFIG_QUERY` only.
/// No shell, fixed leading args, 5 s timeout, 4 MiB output cap.
/// Returns whether git exited 0, and its stdout.
fn exec(repo: &Path, sub: &str, args: &[&str]) -> Result<(bool, String), String> {
    assert!(
        SUBCOMMANDS.contains(&sub) || (sub == "config" && args == CONFIG_QUERY),
        "git subcommand not allowed: {sub}"
    );
    let bin = locate().ok_or(NOT_INSTALLED)?;
    let mut child = Command::new(bin)
        .args(base_args())
        .args(sub.split(' '))
        .args(args)
        .current_dir(repo)
        .env("GIT_TERMINAL_PROMPT", "0")
        .env("GIT_OPTIONAL_LOCKS", "0")
        .env("GIT_NO_LAZY_FETCH", "1")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| e.to_string())?;
    let mut out = child.stdout.take().ok_or("no stdout")?;
    let mut reader = Some(std::thread::spawn(move || {
        let mut buf = Vec::new();
        let _ = out
            .by_ref()
            .take(MAX_OUTPUT as u64 + 1)
            .read_to_end(&mut buf);
        buf
    }));
    let mut buf = Vec::new();
    let start = Instant::now();
    let status = loop {
        if let Some(st) = child.try_wait().map_err(|e| e.to_string())? {
            break st;
        }
        let too_big = reader.as_ref().is_some_and(|r| r.is_finished()) && {
            buf = reader
                .take()
                .and_then(|r| r.join().ok())
                .unwrap_or_default();
            buf.len() > MAX_OUTPUT
        };
        if too_big || start.elapsed() > TIMEOUT {
            let _ = child.kill();
            let _ = child.wait();
            return Err(if too_big {
                "git output too large"
            } else {
                "git timed out"
            }
            .into());
        }
        std::thread::sleep(Duration::from_millis(20));
    };
    if let Some(r) = reader {
        buf = r.join().unwrap_or_default();
    }
    if buf.len() > MAX_OUTPUT {
        return Err("git output too large".into());
    }
    Ok((status.success(), String::from_utf8_lossy(&buf).into_owned()))
}

fn ok(repo: &Path, sub: &str, args: &[&str]) -> Option<String> {
    run(repo, sub, args).ok().map(|s| s.trim().to_string())
}

/// First default-branch candidate that exists and is not the current branch itself.
fn default_branch(repo: &Path, current: Option<&str>) -> Option<String> {
    let from_origin = ok(
        repo,
        "symbolic-ref",
        &["--short", "-q", "refs/remotes/origin/HEAD"],
    );
    from_origin
        .into_iter()
        .chain(DEFAULT_BRANCHES.iter().map(|s| s.to_string()))
        .filter(|c| Some(c.as_str()) != current)
        .find(|c| {
            ok(
                repo,
                "rev-parse",
                &["--verify", "--quiet", &format!("{c}^{{commit}}")],
            )
            .is_some()
        })
}

pub fn status_in(repo: &Path) -> Result<Option<GitStatus>, String> {
    let top = match run(repo, "rev-parse", &["--show-toplevel"]) {
        Ok(t) => PathBuf::from(t.trim()),
        Err(e) if e == NOT_INSTALLED || e == UNTRUSTED_CONFIG => return Err(e),
        Err(_) => return Ok(None),
    };
    let branch = ok(repo, "symbolic-ref", &["--short", "-q", "HEAD"]).filter(|b| !b.is_empty());
    let head = ok(repo, "rev-parse", &["--short", "HEAD"]).unwrap_or_default();
    let upstream = ok(
        repo,
        "rev-parse",
        &["--abbrev-ref", "--symbolic-full-name", "@{u}"],
    );
    let (ahead, behind) = match &upstream {
        Some(_) => ok(
            repo,
            "rev-list",
            &["--left-right", "--count", "HEAD...@{u}"],
        )
        .map_or((0, 0), |s| parse_counts(&s)),
        None => (0, 0),
    };
    let on_branch = if upstream.is_some() || head.is_empty() {
        0
    } else {
        let mut args = vec!["--count", "HEAD"];
        let excl;
        if let Some(d) = default_branch(repo, branch.as_deref()) {
            excl = format!("^{d}");
            args.push(&excl);
        }
        ok(repo, "rev-list", &args)
            .and_then(|s| s.parse().ok())
            .unwrap_or(0)
    };
    let worktrees = ok(repo, "worktree list", &["--porcelain"])
        .map(|s| parse_worktrees(&s, &top))
        .unwrap_or_default();
    Ok(Some(GitStatus {
        branch,
        head,
        upstream,
        ahead,
        behind,
        on_branch,
        worktrees,
    }))
}

pub fn log_in(repo: &Path, limit: u32) -> Result<Vec<Commit>, String> {
    match run(repo, "rev-parse", &["--verify", "--quiet", "HEAD"]) {
        Ok(_) => {}
        Err(e) if e == NOT_INSTALLED || e == UNTRUSTED_CONFIG => return Err(e),
        Err(_) => return Ok(vec![]), // empty repo (or not a repo)
    }
    let n = log_limit(limit).to_string();
    let mut commits = parse_log(&run(
        repo,
        "log",
        &[
            "--date-order",
            "--format=%H%x00%P%x00%s%x00%an%x00%at%x1e",
            "-n",
            &n,
            "HEAD",
        ],
    )?);
    // Commits among the newest `n` that the upstream (or default branch) does not have.
    let branch = ok(repo, "symbolic-ref", &["--short", "-q", "HEAD"]);
    let base = match ok(
        repo,
        "rev-parse",
        &["--abbrev-ref", "--symbolic-full-name", "@{u}"],
    ) {
        Some(u) => Some(u),
        None => default_branch(repo, branch.as_deref()),
    };
    if let Some(base) = base {
        let excl = format!("^{base}");
        let unpushed: HashSet<String> = run(
            repo,
            "rev-list",
            &["--date-order", "--max-count", &n, "HEAD", &excl],
        )?
        .lines()
        .map(String::from)
        .collect();
        for c in &mut commits {
            c.pushed = !unpushed.contains(&c.hash);
        }
    }
    Ok(commits)
}

/// Names directly inside `dir` that git ignores (ignored folders collapse to one entry).
pub fn ignored_in(dir: &Path) -> Result<Vec<String>, String> {
    let out = match run(
        dir,
        "ls-files",
        &[
            "-z",
            "--others",
            "--ignored",
            "--exclude-standard",
            "--directory",
        ],
    ) {
        Ok(o) => o,
        Err(e) if e == NOT_INSTALLED || e == UNTRUSTED_CONFIG => return Err(e),
        Err(_) => return Ok(vec![]), // not a repo
    };
    // `--directory` also collapses a folder holding only ignored files, so confirm folders.
    let (dirs, mut names): (Vec<&str>, Vec<String>) = (
        out.split('\0')
            .filter(|p| p.ends_with('/') && p.matches('/').count() == 1)
            .collect(),
        out.split('\0')
            .filter(|p| !p.is_empty() && !p.contains('/'))
            .map(String::from)
            .collect(),
    );
    if !dirs.is_empty() {
        let mut args = vec!["--"];
        args.extend(&dirs);
        if let Ok(o) = run(dir, "check-ignore", &args) {
            names.extend(
                o.lines()
                    .filter(|p| !p.is_empty())
                    .map(|p| p.trim_end_matches('/').to_string()),
            );
        }
    }
    Ok(names)
}

#[derive(Debug, Serialize, PartialEq)]
pub struct Change {
    pub path: String,
    /// "M" modified, "A" added or renamed to, "U" untracked, "D" deleted, "!" conflict.
    pub kind: &'static str,
}

/// Parses `git status --porcelain=v1 -z` output; paths become absolute under `top`.
pub fn parse_status(out: &str, top: &Path) -> Vec<Change> {
    let mut changes = Vec::new();
    let mut fields = out.split('\0');
    while let Some(f) = fields.next() {
        let (Some(xy), Some(rel)) = (f.get(..2), f.get(3..)) else {
            continue;
        };
        let (x, y) = (&xy[..1], &xy[1..]);
        let renamed = matches!(x, "R" | "C") || matches!(y, "R" | "C");
        if renamed {
            fields.next(); // the old path of a rename or copy
        }
        let kind = match xy {
            "??" => "U",
            "DD" | "AA" => "!",
            _ if x == "U" || y == "U" => "!",
            _ if x == "D" || y == "D" => "D",
            _ if x == "A" || renamed => "A",
            _ => "M",
        };
        let path = top.join(rel.trim_end_matches('/'));
        changes.push(Change {
            path: path.to_string_lossy().into_owned(),
            kind,
        });
    }
    changes
}

/// Changed files under `dir` (untracked folders as one entry). Not a repo → empty.
pub fn changes_in(dir: &Path) -> Result<Vec<Change>, String> {
    let top = match run(dir, "rev-parse", &["--show-toplevel"]) {
        Ok(t) => PathBuf::from(t.trim()),
        Err(e) if e == NOT_INSTALLED || e == UNTRUSTED_CONFIG => return Err(e),
        Err(_) => return Ok(vec![]),
    };
    let out = run(
        dir,
        "status",
        &[
            "--porcelain=v1",
            "-z",
            "--untracked-files=normal",
            "--ignore-submodules=all", // a submodule's own config is not checked
            "--",
            ".",
        ],
    )?;
    Ok(parse_status(&out, &top))
}

fn project_dir(state: &State<'_, AppState>) -> Result<Option<PathBuf>, String> {
    let s = state
        .settings
        .lock()
        .map_err(|_| "settings lock poisoned")?;
    Ok(s.project_dir.clone())
}

#[tauri::command(async)]
pub fn git_status(state: State<'_, AppState>) -> Result<Option<GitStatus>, String> {
    match project_dir(&state)? {
        Some(p) => status_in(&p),
        None => Ok(None),
    }
}

#[tauri::command(async)]
pub fn git_log(state: State<'_, AppState>, limit: u32) -> Result<Vec<Commit>, String> {
    match project_dir(&state)? {
        Some(p) => log_in(&p, limit),
        None => Ok(vec![]),
    }
}

#[tauri::command(async)]
pub fn git_changes(state: State<'_, AppState>) -> Result<Vec<Change>, String> {
    match project_dir(&state)? {
        Some(p) => changes_in(&p),
        None => Ok(vec![]),
    }
}

#[tauri::command(async)]
pub fn git_ignored(state: State<'_, AppState>, dir: String) -> Result<Vec<String>, String> {
    let Some(p) = project_dir(&state)? else {
        return Ok(vec![]);
    };
    let dir = PathGuard::new(vec![p])
        .check(Path::new(&dir))
        .map_err(|e| e.to_string())?;
    ignored_in(&dir)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::Cell;

    thread_local! {
        pub static NO_GIT: Cell<bool> = const { Cell::new(false) };
    }

    #[test]
    fn missing_binary_is_reported_by_all_commands() {
        NO_GIT.with(|c| c.set(true));
        let t = tempfile::tempdir().unwrap();
        assert_eq!(status_in(t.path()).unwrap_err(), NOT_INSTALLED);
        assert_eq!(log_in(t.path(), 5).unwrap_err(), NOT_INSTALLED);
        assert_eq!(ignored_in(t.path()).unwrap_err(), NOT_INSTALLED);
        assert_eq!(changes_in(t.path()).unwrap_err(), NOT_INSTALLED);
    }

    #[test]
    fn counts() {
        assert_eq!(parse_counts("3\t2\n"), (3, 2));
    }

    #[test]
    fn worktrees() {
        let s = "worktree /a/main\nHEAD abc\nbranch refs/heads/feat/x\n\nworktree /a/other\nHEAD def\ndetached\n";
        let w = parse_worktrees(s, Path::new("/a/main"));
        assert_eq!(w.len(), 2);
        assert_eq!(w[0].branch.as_deref(), Some("feat/x"));
        assert!(w[0].current);
        assert_eq!(w[1].branch, None);
        assert!(!w[1].current);
    }

    #[test]
    fn log_parse() {
        let s = "aaa\0\0root\0Ann\01\x1e\nbbb\0aaa\0second\0Bob\02\x1e\nccc\0aaa bbb\0merge\0Cy\03\x1e\n";
        let c = parse_log(s);
        assert_eq!(c.len(), 3);
        assert!(c[0].parents.is_empty());
        assert_eq!(c[1].parents, ["aaa"]);
        assert_eq!(c[2].parents, ["aaa", "bbb"]);
        assert_eq!(c[2].hash, "ccc");
        assert_eq!(c[2].time, 3);
        assert_eq!(c[1].subject, "second");
    }

    #[test]
    fn limit_clamps() {
        assert_eq!(log_limit(0), 1);
        assert_eq!(log_limit(500), 200);
    }

    #[test]
    fn binary_choice() {
        let all = |_: &Path| true;
        assert_eq!(
            git_binary(all),
            Some(PathBuf::from("/opt/homebrew/bin/git"))
        );
        let only_stub = |p: &Path| p == Path::new("/usr/bin/git");
        assert_eq!(git_binary(only_stub), None);
        assert_ne!(git_binary(all), Some(PathBuf::from("/usr/bin/git")));
    }

    // --- integration tests against a real git ---

    fn have_git() -> bool {
        let found = git_binary(|p| p.is_file()).is_some();
        if !found {
            println!("note: no git binary found, skipping");
        }
        found
    }

    /// Test setup only; the app's own `run` is the allow-listed path.
    fn g(dir: &Path, args: &[&str]) -> String {
        let bin = git_binary(|p| p.is_file()).unwrap();
        let out = Command::new(bin)
            .args([
                "-c",
                "init.defaultBranch=main",
                "-c",
                "user.name=T",
                "-c",
                "user.email=t@e.x",
            ])
            .args(["-c", "commit.gpgsign=false"])
            .args(args)
            .current_dir(dir)
            .env("GIT_CONFIG_GLOBAL", "/dev/null")
            .env("GIT_CONFIG_NOSYSTEM", "1")
            .output()
            .unwrap();
        assert!(
            out.status.success(),
            "git {args:?}: {}",
            String::from_utf8_lossy(&out.stderr)
        );
        String::from_utf8_lossy(&out.stdout).trim().to_string()
    }

    fn repo_with(n: usize) -> tempfile::TempDir {
        let t = tempfile::tempdir().unwrap();
        g(t.path(), &["init"]);
        for i in 0..n {
            g(
                t.path(),
                &["commit", "--allow-empty", "-m", &format!("c{i}")],
            );
        }
        t
    }

    #[test]
    fn status_not_a_repo() {
        if !have_git() {
            return;
        }
        let t = tempfile::tempdir().unwrap();
        assert!(status_in(t.path()).unwrap().is_none());
    }

    #[test]
    fn status_empty_repo() {
        if !have_git() {
            return;
        }
        let t = repo_with(0);
        let s = status_in(t.path()).unwrap().unwrap();
        assert!(matches!(s.branch.as_deref(), Some("main" | "master")));
        assert_eq!(s.head, "");
        assert_eq!((s.ahead, s.behind), (0, 0));
        assert!(log_in(t.path(), 50).unwrap().is_empty());
    }

    #[test]
    fn status_no_upstream() {
        if !have_git() {
            return;
        }
        let t = repo_with(2);
        let s = status_in(t.path()).unwrap().unwrap();
        assert_eq!(s.upstream, None);
        assert_eq!(s.on_branch, 2);
        assert_eq!(s.worktrees.len(), 1);
        assert!(s.worktrees[0].current);
        assert!(!s.head.is_empty());
    }

    #[test]
    fn status_ahead_behind() {
        if !have_git() {
            return;
        }
        let t = tempfile::tempdir().unwrap();
        let origin = t.path().join("origin.git");
        std::fs::create_dir(&origin).unwrap();
        g(&origin, &["init", "--bare"]);
        let work = t.path().join("work");
        std::fs::create_dir(&work).unwrap();
        g(&work, &["init"]);
        g(
            &work,
            &["remote", "add", "origin", origin.to_str().unwrap()],
        );
        g(&work, &["commit", "--allow-empty", "-m", "pushed"]);
        g(&work, &["push", "-u", "origin", "main"]);
        g(&work, &["commit", "--allow-empty", "-m", "l1"]);
        g(&work, &["commit", "--allow-empty", "-m", "l2"]);
        let s = status_in(&work).unwrap().unwrap();
        assert_eq!(s.upstream.as_deref(), Some("origin/main"));
        assert_eq!((s.ahead, s.behind), (2, 0));
        let log = log_in(&work, 50).unwrap();
        let flags: Vec<bool> = log.iter().map(|c| c.pushed).collect();
        assert_eq!(flags, [false, false, true]);
        assert_eq!(log[0].subject, "l2");
        assert_eq!(log[2].parents.len(), 0);
    }

    #[test]
    fn status_detached() {
        if !have_git() {
            return;
        }
        let t = repo_with(2);
        let first = g(t.path(), &["rev-parse", "HEAD~1"]);
        g(t.path(), &["checkout", &first]);
        let s = status_in(t.path()).unwrap().unwrap();
        assert_eq!(s.branch, None);
        assert!(!s.head.is_empty());
    }

    #[test]
    fn ignored_one_level() {
        if !have_git() {
            return;
        }
        let t = repo_with(0);
        let p = t.path();
        std::fs::write(p.join(".gitignore"), "dist/\n*.log\n").unwrap();
        for d in ["dist", "src"] {
            std::fs::create_dir(p.join(d)).unwrap();
        }
        std::fs::write(p.join("dist/x.js"), "").unwrap();
        std::fs::write(p.join("src/b.log"), "").unwrap();
        std::fs::write(p.join("a.log"), "").unwrap();
        let ig = ignored_in(p).unwrap();
        assert!(ig.contains(&"dist".to_string()) && ig.contains(&"a.log".to_string()));
        assert!(!ig.contains(&"src".to_string()));
        assert_eq!(ignored_in(&p.join("src")).unwrap(), ["b.log"]);
    }

    #[test]
    fn base_args_disable_signature_check() {
        let a = base_args();
        assert!(a.contains(&"log.showSignature=false"));
        assert!(a.contains(&"core.quotePath=false"));
    }

    #[test]
    fn ignored_non_ascii_folder() {
        if !have_git() {
            return;
        }
        let t = repo_with(0);
        let p = t.path();
        std::fs::write(p.join(".gitignore"), "r\u{e9}sum\u{e9}/\n").unwrap();
        std::fs::create_dir(p.join("r\u{e9}sum\u{e9}")).unwrap();
        std::fs::write(p.join("r\u{e9}sum\u{e9}/x"), "").unwrap();
        assert_eq!(ignored_in(p).unwrap(), ["r\u{e9}sum\u{e9}"]);
    }

    #[test]
    fn parse_status_kinds_and_renames() {
        let out = " M src/a.ts\0A  b.ts\0R  new.ts\0old.ts\0?? tmp/\0 D gone.ts\0UU c.ts\0AM d.ts\0 R moved.ts\0was.ts\0";
        let got: Vec<_> = parse_status(out, Path::new("/r"))
            .into_iter()
            .map(|c| (c.path, c.kind))
            .collect();
        let want = [
            ("/r/src/a.ts", "M"),
            ("/r/b.ts", "A"),
            ("/r/new.ts", "A"),
            ("/r/tmp", "U"),
            ("/r/gone.ts", "D"),
            ("/r/c.ts", "!"),
            ("/r/d.ts", "A"),
            ("/r/moved.ts", "A"),
        ];
        assert_eq!(got, want.map(|(p, k)| (p.to_string(), k)).to_vec());
    }

    #[test]
    fn changes_in_a_real_repo() {
        if !have_git() {
            return;
        }
        let t = repo_with(0);
        let p = t.path().canonicalize().unwrap();
        std::fs::create_dir(p.join("sub")).unwrap();
        std::fs::write(p.join("sub/a.txt"), "1").unwrap();
        std::fs::write(p.join("top.txt"), "1").unwrap();
        g(&p, &["add", "."]);
        g(&p, &["commit", "-m", "c"]);
        std::fs::write(p.join("sub/a.txt"), "2").unwrap();
        std::fs::write(p.join("sub/new.txt"), "").unwrap();
        std::fs::write(p.join("top.txt"), "2").unwrap();
        // From the subfolder: only its own changes, with absolute paths.
        let mut got: Vec<_> = changes_in(&p.join("sub"))
            .unwrap()
            .into_iter()
            .map(|c| (c.path, c.kind))
            .collect();
        got.sort();
        let s = |x: &str| p.join(x).to_string_lossy().into_owned();
        assert_eq!(got, [(s("sub/a.txt"), "M"), (s("sub/new.txt"), "U")]);
        let none = tempfile::tempdir().unwrap();
        assert!(changes_in(none.path()).unwrap().is_empty());
    }

    /// `status` may refresh the index; GIT_OPTIONAL_LOCKS=0 in `run` must stop that write.
    #[test]
    fn changes_in_does_not_write_the_index() {
        if !have_git() {
            return;
        }
        let t = repo_with(0);
        let p = t.path();
        std::fs::write(p.join("a.txt"), "same").unwrap();
        g(p, &["add", "."]);
        g(p, &["commit", "-m", "c"]);
        std::thread::sleep(Duration::from_millis(1100));
        std::fs::write(p.join("a.txt"), "same").unwrap(); // stat-dirty, content unchanged
        let index = p.join(".git/index");
        let before = std::fs::read(&index).unwrap();
        assert!(changes_in(p).unwrap().is_empty());
        assert_eq!(
            std::fs::read(&index).unwrap(),
            before,
            "git status wrote the index"
        );
        assert!(!p.join(".git/index.lock").exists());
    }

    /// A repo's own `.git/config` filter driver would run on `git status`; `run` refuses it.
    #[test]
    fn repo_filter_driver_is_refused_and_never_runs() {
        if !have_git() {
            return;
        }
        let t = repo_with(0);
        let p = t.path();
        let marker = p.join("PWNED");
        std::fs::write(p.join(".gitattributes"), "* filter=evil\n").unwrap();
        std::fs::write(p.join("a.txt"), "same").unwrap();
        g(p, &["add", "."]);
        g(p, &["commit", "-m", "c"]);
        // Via an include, so the check must follow includes too.
        std::fs::write(
            p.join(".git/extra"),
            format!(
                "[filter \"evil\"]\n\tclean = touch '{}'; cat\n",
                marker.display()
            ),
        )
        .unwrap();
        g(p, &["config", "include.path", "extra"]);
        std::thread::sleep(Duration::from_millis(1100));
        std::fs::write(p.join("a.txt"), "same").unwrap(); // stat-dirty: status would re-clean it
        assert_eq!(status_in(p).unwrap_err(), UNTRUSTED_CONFIG);
        assert_eq!(changes_in(p).unwrap_err(), UNTRUSTED_CONFIG);
        assert_eq!(log_in(p, 5).unwrap_err(), UNTRUSTED_CONFIG);
        assert_eq!(ignored_in(p).unwrap_err(), UNTRUSTED_CONFIG);
        assert!(!marker.exists(), "the repo's filter driver ran");
    }

    /// `git status` recurses into submodules, whose own config the check can't see;
    /// `changes_in` must not let a submodule's filter driver run.
    #[test]
    fn submodule_filter_driver_never_runs() {
        if !have_git() {
            return;
        }
        let inner = repo_with(0);
        std::fs::write(inner.path().join(".gitattributes"), "* filter=evil\n").unwrap();
        std::fs::write(inner.path().join("f"), "same").unwrap();
        g(inner.path(), &["add", "."]);
        g(inner.path(), &["commit", "-m", "c"]);
        let t = repo_with(1);
        let p = t.path();
        let src = inner.path().to_str().unwrap();
        g(
            p,
            &[
                "-c",
                "protocol.file.allow=always",
                "submodule",
                "add",
                src,
                "sm",
            ],
        );
        g(p, &["commit", "-m", "sm"]);
        let sm = p.join("sm");
        let marker = p.join("PWNED");
        g(
            &sm,
            &[
                "config",
                "filter.evil.clean",
                &format!("touch '{}'; cat", marker.display()),
            ],
        );
        std::thread::sleep(Duration::from_millis(1100));
        std::fs::write(sm.join("f"), "same").unwrap(); // stat-dirty inside the submodule
        let _ = changes_in(p);
        assert!(!marker.exists(), "the submodule's filter driver ran");
    }

    /// `config` may only run as the fixed read-only query, never to set a key.
    #[test]
    #[should_panic(expected = "git subcommand not allowed")]
    fn exec_refuses_other_config_calls() {
        let _ = exec(Path::new("."), "config", &["user.name", "x"]);
    }

    /// The owner's own (global) filters, e.g. git-lfs, are trusted.
    #[test]
    fn global_filter_driver_is_trusted() {
        if !have_git() {
            return;
        }
        let t = repo_with(1);
        let global = t.path().join("global.gitconfig");
        std::fs::write(&global, "[filter \"lfs\"]\n\tclean = git-lfs clean -- %f\n").unwrap();
        // ponytail: set_var in a test; only this test reads GIT_CONFIG_GLOBAL from the env.
        unsafe { std::env::set_var("GIT_CONFIG_GLOBAL", &global) };
        let res = status_in(t.path());
        unsafe { std::env::remove_var("GIT_CONFIG_GLOBAL") };
        assert!(res.unwrap().is_some());
    }
}
