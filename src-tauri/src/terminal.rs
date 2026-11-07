//! PTY terminal backend. Command text is never logged.
use crate::paths::data_dir;
use crate::state::AppState;
use portable_pty::{CommandBuilder, MasterPty, PtySize, native_pty_system};
use serde::Serialize;
use std::collections::HashMap;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager, State};

#[derive(Serialize, Clone, Debug)]
pub struct TermInfo {
    pub id: u32,
    pub cwd: String,
}

#[derive(Serialize, Clone)]
struct Output {
    id: u32,
    data: String,
}

#[derive(Serialize, Clone)]
struct Exit {
    id: u32,
}

/// First existing of `requested` → `project` → `home`. Anything inside the
/// data folder (including the folder itself) falls back to `home` (invariant 7).
pub fn resolve_start_dir(
    requested: Option<&Path>,
    project: Option<&Path>,
    home: &Path,
    data: &Path,
) -> PathBuf {
    let picked = [requested, project]
        .into_iter()
        .flatten()
        .find(|p| p.is_dir())
        .unwrap_or(home);
    let picked = picked
        .canonicalize()
        .unwrap_or_else(|_| picked.to_path_buf());
    let data = data.canonicalize().unwrap_or_else(|_| data.to_path_buf());
    if picked.starts_with(&data) {
        home.to_path_buf()
    } else {
        picked
    }
}

struct Session {
    writer: Box<dyn Write + Send>,
    master: Box<dyn MasterPty + Send>,
    killer: Box<dyn portable_pty::ChildKiller + Send + Sync>,
}

#[derive(Default)]
pub struct Terminals {
    inner: Mutex<Inner>,
}

#[derive(Default)]
struct Inner {
    sessions: HashMap<u32, Session>,
    next: u32,
}

fn shell() -> String {
    std::env::var("SHELL").unwrap_or_else(|_| "/bin/zsh".into())
}

type Pty = (
    Box<dyn MasterPty + Send>,
    Box<dyn Read + Send>,
    Box<dyn Write + Send>,
    Box<dyn ChildKiller + Send + Sync>,
);

fn open(program: &str, args: &[&str], cwd: &Path, cols: u16, rows: u16) -> Result<Pty, String> {
    let pair = native_pty_system()
        .openpty(PtySize {
            rows,
            cols,
            pixel_width: 0,
            pixel_height: 0,
        })
        .map_err(|e| e.to_string())?;
    let mut cmd = CommandBuilder::new(program);
    cmd.args(args);
    cmd.cwd(cwd);
    cmd.env("TERM", "xterm-256color");
    cmd.env("COLORTERM", "truecolor");
    let child = pair.slave.spawn_command(cmd).map_err(|e| e.to_string())?;
    let reader = pair.master.try_clone_reader().map_err(|e| e.to_string())?;
    let writer = pair.master.take_writer().map_err(|e| e.to_string())?;
    let killer = child.clone_killer();
    Ok((pair.master, reader, writer, killer))
}

/// Decodes `pending` as UTF-8, leaving an incomplete trailing character in it for the
/// next read. Invalid bytes become U+FFFD.
fn drain_utf8(pending: &mut Vec<u8>) -> String {
    let mut out = String::new();
    let mut rest: &[u8] = pending;
    loop {
        match std::str::from_utf8(rest) {
            Ok(s) => {
                out.push_str(s);
                rest = &[];
                break;
            }
            Err(e) => {
                let (valid, after) = rest.split_at(e.valid_up_to());
                out.push_str(std::str::from_utf8(valid).unwrap_or_default());
                match e.error_len() {
                    Some(n) => {
                        out.push(char::REPLACEMENT_CHARACTER);
                        rest = &after[n..];
                    }
                    None => {
                        rest = after;
                        break;
                    }
                }
            }
        }
    }
    let keep = pending.len() - rest.len();
    pending.drain(..keep);
    out
}

fn reader_thread(mut reader: Box<dyn Read + Send>, app: AppHandle, id: u32) {
    std::thread::spawn(move || {
        let mut buf = [0u8; 8192];
        let mut pending = Vec::new();
        loop {
            match reader.read(&mut buf) {
                Ok(0) | Err(_) => break,
                Ok(n) => {
                    pending.extend_from_slice(&buf[..n]);
                    let data = drain_utf8(&mut pending);
                    if !data.is_empty() {
                        let _ = app.emit("term://output", Output { id, data });
                    }
                }
            }
        }
        let _ = app.emit("term://exit", Exit { id });
    });
}

#[tauri::command]
pub fn term_spawn(
    app: AppHandle,
    state: State<AppState>,
    terminals: State<Terminals>,
    cols: u16,
    rows: u16,
    cwd: Option<String>,
) -> Result<TermInfo, String> {
    let project = state
        .settings
        .lock()
        .map_err(|_| "settings lock poisoned".to_string())?
        .project_dir
        .clone();
    let home = PathBuf::from(std::env::var_os("HOME").ok_or("HOME is not set")?);
    let requested = cwd.map(PathBuf::from);
    let dir = resolve_start_dir(requested.as_deref(), project.as_deref(), &home, &data_dir());

    let program = shell();
    let (master, reader, writer, killer) = open(&program, &["-l"], &dir, cols, rows)?;

    let id = {
        let mut inner = terminals
            .inner
            .lock()
            .map_err(|_| "terminal lock poisoned".to_string())?;
        let id = inner.next;
        inner.next = inner.next.wrapping_add(1);
        inner.sessions.insert(
            id,
            Session {
                writer,
                master,
                killer,
            },
        );
        id
    };
    reader_thread(reader, app, id);
    Ok(TermInfo {
        id,
        cwd: dir.to_string_lossy().into_owned(),
    })
}

#[tauri::command]
pub fn term_write(terminals: State<Terminals>, id: u32, data: String) -> Result<(), String> {
    let mut inner = terminals
        .inner
        .lock()
        .map_err(|_| "terminal lock poisoned".to_string())?;
    let s = inner.sessions.get_mut(&id).ok_or("no such terminal")?;
    s.writer
        .write_all(data.as_bytes())
        .map_err(|e| e.to_string())?;
    s.writer.flush().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn term_resize(
    terminals: State<Terminals>,
    id: u32,
    cols: u16,
    rows: u16,
) -> Result<(), String> {
    let inner = terminals
        .inner
        .lock()
        .map_err(|_| "terminal lock poisoned".to_string())?;
    let s = inner.sessions.get(&id).ok_or("no such terminal")?;
    s.master
        .resize(PtySize {
            rows,
            cols,
            pixel_width: 0,
            pixel_height: 0,
        })
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn term_kill(terminals: State<Terminals>, id: u32) -> Result<(), String> {
    let mut inner = terminals
        .inner
        .lock()
        .map_err(|_| "terminal lock poisoned".to_string())?;
    if let Some(mut s) = inner.sessions.remove(&id) {
        let _ = s.killer.kill();
    }
    Ok(())
}

pub fn kill_all(app: &AppHandle) {
    let Some(terminals) = app.try_state::<Terminals>() else {
        return;
    };
    let Ok(mut inner) = terminals.inner.lock() else {
        return;
    };
    for (_, mut s) in inner.sessions.drain() {
        let _ = s.killer.kill();
    }
}

use portable_pty::ChildKiller;

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    struct Layout {
        _t: tempfile::TempDir,
        home: PathBuf,
        data: PathBuf,
        project: PathBuf,
        requested: PathBuf,
    }

    fn layout() -> Layout {
        let t = tempfile::tempdir().unwrap();
        let home = t.path().join("home");
        let data = home.join("big-app-data");
        let project = home.join("code/app");
        let requested = home.join("code/other");
        for d in [&data, &project, &requested] {
            fs::create_dir_all(d).unwrap();
        }
        Layout {
            home: home.canonicalize().unwrap(),
            data: data.canonicalize().unwrap(),
            project: project.canonicalize().unwrap(),
            requested: requested.canonicalize().unwrap(),
            _t: t,
        }
    }

    #[test]
    fn start_dir_prefers_requested() {
        let l = layout();
        assert_eq!(
            resolve_start_dir(Some(&l.requested), Some(&l.project), &l.home, &l.data),
            l.requested
        );
    }

    #[test]
    fn falls_back_to_project() {
        let l = layout();
        let missing = l.home.join("gone");
        assert_eq!(
            resolve_start_dir(Some(&missing), Some(&l.project), &l.home, &l.data),
            l.project
        );
    }

    #[test]
    fn falls_back_to_home_when_missing() {
        let l = layout();
        let missing = l.home.join("gone");
        assert_eq!(
            resolve_start_dir(Some(&missing), Some(&missing), &l.home, &l.data),
            l.home
        );
    }

    #[test]
    fn never_inside_data_dir() {
        let l = layout();
        let inside = l.data.join("notes");
        fs::create_dir_all(&inside).unwrap();
        assert_eq!(
            resolve_start_dir(Some(&inside), Some(&l.project), &l.home, &l.data),
            l.home
        );
    }

    #[test]
    fn never_data_dir_itself() {
        let l = layout();
        assert_eq!(
            resolve_start_dir(Some(&l.data), None, &l.home, &l.data),
            l.home
        );
    }

    /// Feeds `bytes` split at every position and checks the joined output.
    fn split_everywhere(text: &str) {
        let bytes = text.as_bytes();
        for cut in 0..=bytes.len() {
            let mut pending = bytes[..cut].to_vec();
            let mut out = drain_utf8(&mut pending);
            pending.extend_from_slice(&bytes[cut..]);
            out.push_str(&drain_utf8(&mut pending));
            assert_eq!(out, text, "split at {cut}");
            assert!(pending.is_empty());
        }
    }

    #[test]
    fn utf8_split_across_reads_is_kept_whole() {
        split_everywhere("café"); // 2-byte
        split_everywhere("a€b"); // 3-byte
        split_everywhere("x😀y"); // 4-byte
    }

    #[test]
    fn utf8_invalid_bytes_become_replacement() {
        let mut pending = vec![b'a', 0xff, b'b'];
        assert_eq!(drain_utf8(&mut pending), "a\u{fffd}b");
        assert!(pending.is_empty());
    }

    #[test]
    fn spawn_echo_roundtrip() {
        let t = tempfile::tempdir().unwrap();
        let (_master, mut reader, _writer, _killer) =
            open("/bin/sh", &["-c", "echo hi"], t.path(), 80, 24).unwrap();
        let mut out = Vec::new();
        reader.read_to_end(&mut out).unwrap();
        assert!(String::from_utf8_lossy(&out).contains("hi"));
    }
}
