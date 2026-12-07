//! Language servers for the Code editor. Privacy-critical: this module spawns processes.
//! It starts only three known servers (`rust-analyzer`, `typescript-language-server`,
//! `pyright-langserver` or `basedpyright-langserver`), only in a project folder that passes
//! `validate_project_dir`, and relays their JSON-RPC messages to the main webview.

use crate::paths::{PathError, data_dir, validate_project_dir};
use serde::Serialize;
use std::collections::HashMap;
use std::io::{Read, Write};
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::{Mutex, OnceLock};
use tauri::{AppHandle, Emitter, EventTarget, Manager, State};

type Server = (&'static str, &'static [&'static str]);

/// Candidates per language, in preference order.
fn candidates(language: &str) -> &'static [Server] {
    match language {
        "rust" => &[("rust-analyzer", &[])],
        "typescript" => &[("typescript-language-server", &["--stdio"])],
        "python" => &[
            ("pyright-langserver", &["--stdio"]),
            ("basedpyright-langserver", &["--stdio"]),
        ],
        _ => &[],
    }
}

/// Program and args for `language`, or `None` for an unknown language or none installed.
pub fn server_for(language: &str, installed: impl Fn(&str) -> bool) -> Option<Server> {
    candidates(language)
        .iter()
        .copied()
        .find(|(p, _)| installed(p))
}

/// `Content-Length: <bytes>\r\n\r\n<body>`.
pub fn frame(body: &str) -> Vec<u8> {
    let mut out = format!("Content-Length: {}\r\n\r\n", body.len()).into_bytes();
    out.extend_from_slice(body.as_bytes());
    out
}

/// Splits a server's stdout bytes into message bodies, whatever the read boundaries.
#[derive(Default)]
pub struct Framer {
    buf: Vec<u8>,
}

impl Framer {
    pub fn new() -> Self {
        Self::default()
    }

    /// Appends `chunk`; returns every body now complete, in order. Partial data is kept.
    pub fn push(&mut self, chunk: &[u8]) -> Vec<String> {
        self.buf.extend_from_slice(chunk);
        let mut out = vec![];
        while let Some(end) = self.buf.windows(4).position(|w| w == b"\r\n\r\n") {
            let head = String::from_utf8_lossy(&self.buf[..end]).into_owned();
            let len = head.lines().find_map(|l| {
                let (k, v) = l.split_once(':')?;
                k.trim()
                    .eq_ignore_ascii_case("content-length")
                    .then(|| v.trim().parse::<usize>().ok())?
            });
            let start = end + 4;
            let Some(len) = len else {
                // Header block without a usable length: drop it and resync.
                self.buf.drain(..start);
                continue;
            };
            if self.buf.len() < start + len {
                break;
            }
            let body: Vec<u8> = self.buf.drain(..start + len).skip(start).collect();
            out.push(String::from_utf8_lossy(&body).into_owned());
        }
        out
    }
}

/// Last non-empty line of `$SHELL -l -c 'echo $PATH'` output (rc-file noise comes first).
fn login_path(shell_output: &str) -> Option<String> {
    shell_output
        .lines()
        .map(str::trim)
        .rfind(|l| !l.is_empty())
        .map(str::to_string)
}

/// PATH as a login shell sees it: a GUI launch has a short PATH, and the servers need
/// `node` / `cargo`. Resolved once; falls back to this process's PATH.
// ponytail: a login shell that hangs on startup blocks the first start; add a timeout if seen.
fn path() -> &'static str {
    static PATH: OnceLock<String> = OnceLock::new();
    PATH.get_or_init(|| {
        let shell = std::env::var("SHELL").unwrap_or_else(|_| "/bin/zsh".into());
        Command::new(shell)
            .args(["-l", "-c", "echo $PATH"])
            .stdin(Stdio::null())
            .stderr(Stdio::null())
            .output()
            .ok()
            .and_then(|o| login_path(&String::from_utf8_lossy(&o.stdout)))
            .unwrap_or_else(|| std::env::var("PATH").unwrap_or_default())
    })
}

fn installed(name: &str) -> bool {
    std::env::split_paths(path()).any(|dir| {
        std::fs::metadata(dir.join(name))
            .is_ok_and(|m| m.is_file() && m.permissions().mode() & 0o111 != 0)
    })
}

/// The canonical project root, or a `forbidden: ...` error (data folder, inside/around it, `/`, home).
fn check_root(root: &Path, home: &Path, data: &Path) -> Result<PathBuf, String> {
    validate_project_dir(root, home, data).map_err(|e| match e {
        PathError::Forbidden(_) => e.to_string(),
        other => format!("forbidden: {other}"),
    })
}

struct Running {
    language: String,
    root: PathBuf,
    child: Child,
    stdin: ChildStdin,
}

#[derive(Default)]
struct Inner {
    next: u32,
    servers: HashMap<u32, Running>,
}

#[derive(Default)]
pub struct LspServers {
    inner: Mutex<Inner>,
}

#[derive(Serialize, Clone)]
struct Message {
    id: u32,
    body: String,
}

#[derive(Serialize, Clone)]
struct Exit {
    id: u32,
}

/// Events go to the main webview only; browser pages never see them.
fn to_main<S: Serialize + Clone>(app: &AppHandle, event: &str, payload: S) {
    let _ = app.emit_to(EventTarget::webview("main"), event, payload);
}

fn reader_thread(mut stdout: impl Read + Send + 'static, app: AppHandle, id: u32) {
    std::thread::spawn(move || {
        let mut framer = Framer::new();
        let mut buf = [0u8; 8192];
        while let Ok(n) = stdout.read(&mut buf) {
            if n == 0 {
                break;
            }
            for body in framer.push(&buf[..n]) {
                to_main(&app, "lsp://message", Message { id, body });
            }
        }
        // Still registered means it died on its own (lsp_stop removes the entry first):
        // reap it and tell the webview. A deliberate stop emits no exit.
        let gone = app
            .state::<LspServers>()
            .inner
            .lock()
            .ok()
            .and_then(|mut i| i.servers.remove(&id));
        if let Some(mut s) = gone {
            let _ = s.child.kill();
            let _ = s.child.wait();
            to_main(&app, "lsp://exit", Exit { id });
        }
    });
}

/// Starts (or reuses) the server for `language` in `root`. Errors start with `missing:`
/// (no server installed), `forbidden:` (root refused) or `failed:` (could not start).
#[tauri::command]
pub fn lsp_start(
    app: AppHandle,
    state: State<LspServers>,
    language: String,
    root: String,
) -> Result<u32, String> {
    let home = PathBuf::from(std::env::var_os("HOME").ok_or("failed: HOME is not set")?);
    let root = check_root(Path::new(&root), &home, &data_dir())?;
    let mut inner = state
        .inner
        .lock()
        .map_err(|_| "failed: lsp lock poisoned".to_string())?;
    if let Some((id, _)) = inner
        .servers
        .iter()
        .find(|(_, s)| s.language == language && s.root == root)
    {
        return Ok(*id);
    }
    let (program, args) = server_for(&language, installed)
        .ok_or_else(|| format!("missing: no language server installed for {language}"))?;
    let mut child = Command::new(program)
        .args(args)
        .current_dir(&root)
        .env("PATH", path())
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| format!("failed: {e}"))?;
    let (Some(stdin), Some(stdout)) = (child.stdin.take(), child.stdout.take()) else {
        let _ = child.kill();
        return Err("failed: no pipes".into());
    };
    let id = inner.next;
    inner.next = inner.next.wrapping_add(1);
    inner.servers.insert(
        id,
        Running {
            language,
            root,
            child,
            stdin,
        },
    );
    reader_thread(stdout, app, id);
    Ok(id)
}

/// Writes one framed message to the server. The lock is held for the write, so a server
/// that stops reading its stdin would stall other calls. // ponytail: per-server locks if seen.
#[tauri::command]
pub fn lsp_send(state: State<LspServers>, id: u32, body: String) -> Result<(), String> {
    let mut inner = state
        .inner
        .lock()
        .map_err(|_| "lsp lock poisoned".to_string())?;
    let s = inner
        .servers
        .get_mut(&id)
        .ok_or("no such language server")?;
    s.stdin
        .write_all(&frame(&body))
        .map_err(|e| e.to_string())?;
    s.stdin.flush().map_err(|e| e.to_string())
}

/// Kills the server. No `lsp://exit` follows: the caller asked for it.
#[tauri::command]
pub fn lsp_stop(state: State<LspServers>, id: u32) -> Result<(), String> {
    let mut inner = state
        .inner
        .lock()
        .map_err(|_| "lsp lock poisoned".to_string())?;
    if let Some(mut s) = inner.servers.remove(&id) {
        let _ = s.child.kill();
        let _ = s.child.wait();
    }
    Ok(())
}

pub fn kill_all(app: &AppHandle) {
    let Some(servers) = app.try_state::<LspServers>() else {
        return;
    };
    let Ok(mut inner) = servers.inner.lock() else {
        return;
    };
    for (_, mut s) in inner.servers.drain() {
        let _ = s.child.kill();
        let _ = s.child.wait();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn framer_joins_split_chunks() {
        let mut f = Framer::new();
        assert!(f.push(b"Content-Len").is_empty());
        assert_eq!(f.push(b"gth: 2\r\n\r\n{}"), ["{}"]);
    }

    #[test]
    fn framer_splits_two_messages() {
        let mut f = Framer::new();
        let mut data = frame("{\"a\":1}");
        data.extend(frame("{}"));
        assert_eq!(f.push(&data), ["{\"a\":1}", "{}"]);
    }

    #[test]
    fn framer_counts_bytes() {
        let body = "{\"t\":\"é😀\"}";
        let mut f = Framer::new();
        let mut got = vec![];
        for b in frame(body) {
            got.extend(f.push(&[b]));
        }
        assert_eq!(got, [body]);
    }

    #[test]
    fn frame_uses_byte_length() {
        assert!(frame("é").starts_with(b"Content-Length: 2\r\n\r\n"));
    }

    #[test]
    fn login_path_takes_last_line() {
        assert_eq!(
            login_path("motd\n/usr/bin:/bin\n"),
            Some("/usr/bin:/bin".to_string())
        );
        assert_eq!(login_path(""), None);
        assert_eq!(login_path("\n \n"), None);
    }

    #[test]
    fn start_refuses_data_folder_and_home() {
        let t = tempfile::tempdir().unwrap();
        let home = t.path().join("home");
        let data = home.join("big-app-data");
        let project = home.join("code");
        std::fs::create_dir_all(data.join("sub")).unwrap();
        std::fs::create_dir_all(&project).unwrap();
        for bad in [data.clone(), data.join("sub"), home.clone()] {
            let err = check_root(&bad, &home, &data).unwrap_err();
            assert!(err.starts_with("forbidden:"), "{err}");
        }
        assert!(check_root(&project, &home, &data).is_ok());
    }

    #[test]
    fn server_table() {
        assert_eq!(
            server_for("rust", |_| true),
            Some(("rust-analyzer", &[][..]))
        );
        assert_eq!(
            server_for("typescript", |_| true),
            Some(("typescript-language-server", &["--stdio"][..]))
        );
        assert_eq!(
            server_for("python", |p| p == "basedpyright-langserver"),
            Some(("basedpyright-langserver", &["--stdio"][..]))
        );
        assert_eq!(server_for("go", |_| true), None);
        assert_eq!(server_for("rust", |_| false), None);
    }
}
