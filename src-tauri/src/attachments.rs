//! Images and files in notes (spec 2026-11-15-notes-attachments-design.md). Privacy-critical:
//! files are only written into `notes/attachments/`, never overwritten, and the UI never names a
//! source path: dropped paths stay here behind one-time tickets.
use crate::paths::{PathError, PathGuard};
use std::collections::HashMap;
use std::fs;
use std::io::{self, Read};
use std::path::{Component, Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant};

pub const DIR: &str = "attachments";
/// Largest file that may be attached.
pub const MAX_ATTACH: u64 = 200 * 1024 * 1024;
/// Largest image the editor shows.
pub const MAX_SHOW: u64 = 20 * 1024 * 1024;
const MAX_NAME: usize = 120;
const TICKET_LIFE: Duration = Duration::from_secs(30);

const IMAGES: [&str; 9] = [
    "png", "jpg", "jpeg", "gif", "webp", "heic", "tiff", "tif", "svg",
];
/// Types that open in their macOS app. Anything else is only shown in Finder, so a click never
/// runs a program (.app, .command, .sh, executables).
const OPENABLE: [&str; 20] = [
    "pdf", "txt", "md", "csv", "rtf", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "pages",
    "numbers", "key", "mp3", "m4a", "wav", "mp4", "mov", "zip",
];

fn ext_of(p: &Path) -> String {
    p.extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase()
}

pub fn is_image(p: &Path) -> bool {
    IMAGES.contains(&ext_of(p).as_str())
}

/// A safe file name: no separators, control characters or leading dots, at most 120 characters
/// with the extension kept. Empty → "file".
pub fn clean_name(raw: &str) -> String {
    let s: String = raw
        .chars()
        .filter(|c| !c.is_control() && *c != '/' && *c != '\\' && *c != ':')
        .collect();
    let s = s.trim().trim_start_matches('.').trim();
    if s.is_empty() {
        return "file".into();
    }
    if s.chars().count() <= MAX_NAME {
        return s.to_string();
    }
    let (stem, ext) = split_ext(s);
    let keep = MAX_NAME.saturating_sub(ext.chars().count());
    format!("{}{}", stem.chars().take(keep).collect::<String>(), ext)
}

/// ("photo", ".jpg"); a name without a dot (or only a leading one) has no extension.
fn split_ext(name: &str) -> (&str, &str) {
    match name.rfind('.') {
        Some(i) if i > 0 => (&name[..i], &name[i..]),
        _ => (name, ""),
    }
}

/// The name of a pasted image, from its MIME type; None if the type is not an image we keep.
pub fn pasted_name(mime: &str, now: chrono::DateTime<chrono::Local>) -> Option<String> {
    let ext = match mime.trim().to_ascii_lowercase().as_str() {
        "image/png" => "png",
        "image/jpeg" | "image/jpg" => "jpg",
        "image/gif" => "gif",
        "image/webp" => "webp",
        "image/heic" => "heic",
        "image/tiff" => "tiff",
        _ => return None,
    };
    Some(format!(
        "Pasted image {}.{ext}",
        now.format("%Y-%m-%d %H%M%S")
    ))
}

/// Creates `dir/name`, or `dir/name 1`, `name 2`… if taken. Never opens an existing file.
fn create_free(dir: &Path, name: &str) -> Result<(fs::File, PathBuf), PathError> {
    let (stem, ext) = split_ext(name);
    for n in 0..10_000 {
        let candidate = if n == 0 {
            name.to_string()
        } else {
            format!("{stem} {n}{ext}")
        };
        let p = dir.join(candidate);
        match fs::OpenOptions::new().write(true).create_new(true).open(&p) {
            Ok(f) => return Ok((f, p)),
            Err(e) if e.kind() == io::ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(e.into()),
        }
    }
    Err(PathError::Forbidden("no free file name".into()))
}

/// `notes/attachments/`, made if missing, checked to be inside the notes folder.
fn attachments_dir(notes: &Path) -> Result<PathBuf, PathError> {
    let guard = PathGuard::new(vec![notes.to_path_buf()]);
    let dir = guard.check(&notes.join(DIR))?;
    fs::create_dir_all(&dir)?;
    // Checked again now that it exists: a symlinked `attachments` pointing out is refused.
    guard.check(&dir)
}

/// Writes from `src` into a new file named `name`. A failed write removes the file.
fn write_new(notes: &Path, name: &str, src: &mut dyn Read) -> Result<PathBuf, PathError> {
    let (mut f, p) = create_free(&attachments_dir(notes)?, &clean_name(name))?;
    let copied = io::copy(&mut src.take(MAX_ATTACH + 1), &mut f).and_then(|n| {
        f.sync_all()?;
        Ok(n)
    });
    match copied {
        Ok(n) if n <= MAX_ATTACH => Ok(p),
        Ok(_) => {
            let _ = fs::remove_file(&p);
            Err(PathError::Forbidden(format!(
                "{name} is too large (over 200 MB)."
            )))
        }
        Err(e) => {
            let _ = fs::remove_file(&p);
            Err(e.into())
        }
    }
}

/// Saves pasted bytes as a new attachment.
pub fn save_bytes(notes: &Path, name: &str, bytes: &[u8]) -> Result<PathBuf, PathError> {
    write_new(notes, name, &mut &bytes[..])
}

/// Copies a file the owner dropped or picked (a path from macOS, never from the UI).
pub fn copy_in(notes: &Path, src: &Path) -> Result<PathBuf, PathError> {
    let name = src
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default();
    let meta = fs::metadata(src).map_err(|_| PathError::NotFound)?;
    if !meta.is_file() {
        return Err(PathError::Forbidden(format!(
            "{name} is a folder; only files can be added."
        )));
    }
    if meta.len() > MAX_ATTACH {
        return Err(PathError::Forbidden(format!(
            "{name} is too large (over 200 MB)."
        )));
    }
    write_new(notes, &name, &mut fs::File::open(src)?)
}

/// The note's folder relative to `notes` ("" or "daily"). The note need not exist yet (today's
/// page is written on its first save), but it must be a `.md` path inside the notes folder.
fn note_rel_dir(notes: &Path, note: &Path) -> Result<PathBuf, PathError> {
    let p = PathGuard::new(vec![notes.to_path_buf()]).check(note)?;
    if !p.extension().is_some_and(|e| e.eq_ignore_ascii_case("md")) {
        return Err(PathError::Forbidden("not a note".into()));
    }
    let notes = notes.canonicalize()?;
    Ok(p.parent()
        .and_then(|d| d.strip_prefix(&notes).ok())
        .map(Path::to_path_buf)
        .unwrap_or_default())
}

/// Characters written as %XX so every Markdown tool reads the link.
fn encode(s: &str) -> String {
    let mut out = String::new();
    for c in s.chars() {
        match c {
            ' ' | '(' | ')' | '[' | ']' | '<' | '>' | '%' | '#' | '?' => {
                out.push_str(&format!("%{:02X}", c as u32))
            }
            _ => out.push(c),
        }
    }
    out
}

/// Decodes %XX; None if the result is not UTF-8 or a % is malformed.
fn decode(s: &str) -> Option<String> {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'%' {
            let hex = std::str::from_utf8(b.get(i + 1..i + 3)?).ok()?;
            out.push(u8::from_str_radix(hex, 16).ok()?);
            i += 3;
        } else {
            out.push(b[i]);
            i += 1;
        }
    }
    String::from_utf8(out).ok()
}

/// The Markdown line for `file` (inside `notes/attachments/`) in `note`:
/// `![](attachments/x.png)` for images, `[x.pdf](attachments/x.pdf)` for other files.
pub fn markdown_line(notes: &Path, note: &Path, file: &Path) -> Result<String, PathError> {
    let depth = note_rel_dir(notes, note)?.components().count();
    let name = file
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .ok_or(PathError::NotFound)?;
    let link = format!("{}{DIR}/{}", "../".repeat(depth), encode(&name));
    Ok(if is_image(file) {
        format!("![]({link})")
    } else {
        format!("[{}]({link})", name.replace(['[', ']'], ""))
    })
}

/// The file a note's link points to. Refuses URLs with a scheme, absolute paths, and anything
/// that resolves outside the notes folder (`..`, symlinks out).
pub fn resolve_link(notes: &Path, note: &Path, link: &str) -> Result<PathBuf, PathError> {
    let rel = decode(link.trim()).ok_or(PathError::Forbidden("bad link".into()))?;
    let rel_path = Path::new(&rel);
    if rel.contains(':') || rel_path.is_absolute() {
        return Err(PathError::OutsideAllowed);
    }
    let base = notes.join(note_rel_dir(notes, note)?);
    // Resolve `..` by hand so a missing file still gets a clean path to check.
    let mut p = base;
    for c in rel_path.components() {
        match c {
            Component::Normal(x) => p.push(x),
            Component::ParentDir => {
                p.pop();
            }
            Component::CurDir => {}
            _ => return Err(PathError::OutsideAllowed),
        }
    }
    let p = PathGuard::new(vec![notes.to_path_buf()]).check(&p)?;
    if !p.is_file() {
        return Err(PathError::NotFound);
    }
    Ok(p)
}

/// An image as a `data:` URL for the editor (the CSP allows `data:` in img-src only).
pub fn data_url(file: &Path) -> Result<String, PathError> {
    use base64::Engine;
    let mime = match ext_of(file).as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "heic" => "image/heic",
        "tiff" | "tif" => "image/tiff",
        "svg" => "image/svg+xml",
        _ => return Err(PathError::Forbidden("not an image".into())),
    };
    if fs::metadata(file)?.len() > MAX_SHOW {
        return Err(PathError::Forbidden(
            "image is too large to show (over 20 MB)".into(),
        ));
    }
    let bytes = fs::read(file)?;
    Ok(format!(
        "data:{mime};base64,{}",
        base64::engine::general_purpose::STANDARD.encode(bytes)
    ))
}

/// Whether a click opens the file in its app or only shows it in Finder.
#[derive(Debug, PartialEq)]
pub enum OpenWith {
    App,
    Finder,
}

pub fn open_with(file: &Path) -> OpenWith {
    let ext = ext_of(file);
    if is_image(file) || OPENABLE.contains(&ext.as_str()) {
        OpenWith::App
    } else {
        OpenWith::Finder
    }
}

/// Paths from a Finder drop, kept here until the UI says the drop landed on a note.
#[derive(Default)]
pub struct Tickets {
    next: Mutex<(u64, HashMap<u64, (Instant, Vec<PathBuf>)>)>,
}

impl Tickets {
    pub fn issue(&self, paths: Vec<PathBuf>, now: Instant) -> u64 {
        let mut g = self.next.lock().unwrap_or_else(|e| e.into_inner());
        g.1.retain(|_, (at, _)| now.duration_since(*at) < TICKET_LIFE);
        g.0 += 1;
        let id = g.0;
        g.1.insert(id, (now, paths));
        id
    }

    /// The ticket's paths, once; None if unknown, used or older than 30 s.
    pub fn take(&self, id: u64, now: Instant) -> Option<Vec<PathBuf>> {
        let mut g = self.next.lock().unwrap_or_else(|e| e.into_inner());
        let (at, paths) = g.1.remove(&id)?;
        (now.duration_since(at) < TICKET_LIFE).then_some(paths)
    }
}

// ---------------------------------------------------------------------------------------------
// Commands (main webview only, see capabilities/main.json) and the Finder drop handler.

/// What an attach returns: the Markdown lines to insert, and a message per file that failed.
#[derive(serde::Serialize, Debug, Default)]
pub struct Attached {
    pub lines: Vec<String>,
    pub errors: Vec<String>,
}

fn message(e: PathError) -> String {
    match e {
        PathError::Forbidden(m) => m,
        e => e.to_string(),
    }
}

/// Copies each path in; a file that fails is reported and the others still go in.
fn attach_paths(notes: &Path, note: &Path, paths: &[PathBuf]) -> Result<Attached, PathError> {
    note_rel_dir(notes, note)?; // a bad note fails before anything is copied
    let mut out = Attached::default();
    for p in paths {
        match copy_in(notes, p).and_then(|f| markdown_line(notes, note, &f)) {
            Ok(line) => out.lines.push(line),
            Err(e) => out.errors.push(message(e)),
        }
    }
    Ok(out)
}

fn header(request: &tauri::ipc::Request<'_>, name: &str) -> Option<String> {
    let v = request.headers().get(name)?.to_str().ok()?;
    decode(v)
}

/// ⌘V: the raw request body is the file. Headers (percent-encoded): `x-note` the note path,
/// `x-mime` the type, and `x-name` when the clipboard gave a file name (a file copied in Finder).
#[tauri::command]
pub fn attach_bytes(request: tauri::ipc::Request<'_>) -> Result<String, PathError> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err(PathError::Forbidden("expected the file's bytes".into()));
    };
    let notes = crate::paths::notes_dir();
    let note = PathBuf::from(header(&request, "x-note").ok_or(PathError::NotFound)?);
    note_rel_dir(&notes, &note)?;
    let name = match header(&request, "x-name") {
        Some(n) => clean_name(&n),
        None => pasted_name(
            &header(&request, "x-mime").unwrap_or_default(),
            chrono::Local::now(),
        )
        .ok_or(PathError::Forbidden("only images can be pasted".into()))?,
    };
    let file = save_bytes(&notes, &name, bytes)?;
    markdown_line(&notes, &note, &file)
}

/// The UI found that drop `ticket` landed on `note`: copy the dropped files in.
#[tauri::command]
pub fn attach_drop(
    tickets: tauri::State<'_, Tickets>,
    ticket: u64,
    note: String,
) -> Result<Attached, PathError> {
    let paths = tickets
        .take(ticket, Instant::now())
        .ok_or(PathError::Forbidden(
            "the drop has expired; drop the files again".into(),
        ))?;
    attach_paths(&crate::paths::notes_dir(), Path::new(&note), &paths)
}

/// "/" → File…: the macOS picker runs here, so the UI never names a source path.
#[tauri::command]
pub async fn attach_pick(app: tauri::AppHandle, note: String) -> Result<Attached, PathError> {
    use tauri_plugin_dialog::DialogExt;
    let notes = crate::paths::notes_dir();
    note_rel_dir(&notes, Path::new(&note))?;
    let picked = app
        .dialog()
        .file()
        .blocking_pick_files()
        .unwrap_or_default();
    let paths: Vec<PathBuf> = picked
        .into_iter()
        .filter_map(|f| f.into_path().ok())
        .collect();
    attach_paths(&notes, Path::new(&note), &paths)
}

#[tauri::command]
pub fn attachment_data(note: String, link: String) -> Result<String, PathError> {
    let notes = crate::paths::notes_dir();
    data_url(&resolve_link(&notes, Path::new(&note), &link)?)
}

#[tauri::command]
pub fn open_attachment(note: String, link: String) -> Result<(), PathError> {
    let file = resolve_link(&crate::paths::notes_dir(), Path::new(&note), &link)?;
    match open_with(&file) {
        OpenWith::App => mac::open(&file),
        OpenWith::Finder => mac::reveal(&file),
    }
}

#[derive(serde::Serialize, Clone)]
struct Dropped {
    ticket: u64,
    /// Physical pixels in the window; the UI divides by devicePixelRatio.
    x: f64,
    y: f64,
    count: usize,
}

/// A Finder drop on the main window: keep the paths behind a ticket and tell the UI where it
/// landed. Nothing is copied unless the UI then calls `attach_drop` for a note.
pub fn on_drop(window: &tauri::Window, paths: &[PathBuf], position: tauri::PhysicalPosition<f64>) {
    use tauri::{Emitter, Manager};
    if window.label() != "main" || paths.is_empty() {
        return;
    }
    let ticket = window
        .state::<Tickets>()
        .issue(paths.to_vec(), Instant::now());
    let _ = window.emit_to(
        "main",
        "attach://dropped",
        Dropped {
            ticket,
            x: position.x,
            y: position.y,
            count: paths.len(),
        },
    );
}

/// macOS only (see the "Windows later" note): open in the default app, or select in Finder.
mod mac {
    use crate::paths::PathError;
    use objc2_app_kit::NSWorkspace;
    use objc2_foundation::{NSString, NSURL};
    use std::path::Path;

    pub fn open(p: &Path) -> Result<(), PathError> {
        let url = NSURL::fileURLWithPath(&NSString::from_str(&p.to_string_lossy()));
        if NSWorkspace::sharedWorkspace().openURL(&url) {
            Ok(())
        } else {
            Err(PathError::Io("no app could open the file".into()))
        }
    }

    pub fn reveal(p: &Path) -> Result<(), PathError> {
        let file = NSString::from_str(&p.to_string_lossy());
        let root = NSString::from_str("");
        if NSWorkspace::sharedWorkspace().selectFile_inFileViewerRootedAtPath(Some(&file), &root) {
            Ok(())
        } else {
            Err(PathError::Io("Finder could not show the file".into()))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn setup() -> (tempfile::TempDir, PathBuf) {
        let t = tempfile::tempdir().unwrap();
        let notes = t.path().join("notes");
        fs::create_dir_all(notes.join("daily")).unwrap();
        (t, notes.canonicalize().unwrap())
    }

    fn names(dir: &Path) -> Vec<String> {
        let mut v: Vec<String> = fs::read_dir(dir)
            .unwrap()
            .map(|e| e.unwrap().file_name().to_string_lossy().into_owned())
            .collect();
        v.sort();
        v
    }

    #[test]
    fn names_are_cleaned() {
        assert_eq!(clean_name("photo.jpg"), "photo.jpg");
        assert_eq!(clean_name("../../etc/passwd"), "etcpasswd");
        assert_eq!(clean_name(".hidden.png"), "hidden.png");
        assert_eq!(clean_name("a\u{0}b\nc.pdf"), "abc.pdf");
        assert_eq!(clean_name("  "), "file");
        assert_eq!(clean_name("..."), "file");
        let long = format!("{}.pdf", "x".repeat(300));
        let cut = clean_name(&long);
        assert_eq!(cut.chars().count(), 120);
        assert!(cut.ends_with(".pdf"));
    }

    #[test]
    fn pasted_names_follow_the_image_type() {
        use chrono::TimeZone;
        let t = chrono::Local
            .with_ymd_and_hms(2026, 11, 15, 14, 30, 12)
            .unwrap();
        assert_eq!(
            pasted_name("image/png", t).unwrap(),
            "Pasted image 2026-11-15 143012.png"
        );
        assert_eq!(
            pasted_name("image/jpeg", t).unwrap(),
            "Pasted image 2026-11-15 143012.jpg"
        );
        assert_eq!(pasted_name("text/html", t), None);
        assert_eq!(pasted_name("application/x-sh", t), None);
    }

    #[test]
    fn writes_go_only_into_attachments_and_never_overwrite() {
        let (_t, n) = setup();
        let a = save_bytes(&n, "photo.jpg", b"one").unwrap();
        let b = save_bytes(&n, "photo.jpg", b"two").unwrap();
        let c = save_bytes(&n, "../../escape.jpg", b"three").unwrap();
        let dir = n.join(DIR);
        assert_eq!(a, dir.join("photo.jpg"));
        assert_eq!(b, dir.join("photo 1.jpg"));
        assert_eq!(c, dir.join("escape.jpg"));
        assert_eq!(fs::read(&a).unwrap(), b"one");
        assert_eq!(names(&dir), ["escape.jpg", "photo 1.jpg", "photo.jpg"]);
        assert_eq!(names(&n), [DIR, "daily"]);
    }

    #[test]
    fn a_symlinked_attachments_folder_is_refused() {
        let (t, n) = setup();
        let out = t.path().join("elsewhere");
        fs::create_dir(&out).unwrap();
        std::os::unix::fs::symlink(&out, n.join(DIR)).unwrap();
        assert!(matches!(
            save_bytes(&n, "x.png", b"x"),
            Err(PathError::OutsideAllowed)
        ));
        assert!(names(&out).is_empty());
    }

    #[test]
    fn copy_in_copies_files_and_refuses_folders() {
        let (t, n) = setup();
        let src = t.path().join("Report Q3.pdf");
        fs::write(&src, b"%PDF").unwrap();
        let p = copy_in(&n, &src).unwrap();
        assert_eq!(p, n.join(DIR).join("Report Q3.pdf"));
        assert_eq!(fs::read(&p).unwrap(), b"%PDF");
        assert!(src.exists(), "the original stays");
        assert!(matches!(
            copy_in(&n, t.path()),
            Err(PathError::Forbidden(_))
        ));
        assert!(matches!(
            copy_in(&n, &t.path().join("gone.pdf")),
            Err(PathError::NotFound)
        ));
    }

    #[test]
    fn markdown_lines_are_relative_and_encoded() {
        let (_t, n) = setup();
        let img = n.join(DIR).join("Pasted image 1.png");
        let pdf = n.join(DIR).join("Report (Q3).pdf");
        assert_eq!(
            markdown_line(&n, &n.join("Trip.md"), &img).unwrap(),
            "![](attachments/Pasted%20image%201.png)"
        );
        assert_eq!(
            markdown_line(&n, &n.join("daily/2026-11-15.md"), &pdf).unwrap(),
            "[Report (Q3).pdf](../attachments/Report%20%28Q3%29.pdf)"
        );
        // The note need not exist yet, but it must be a note inside the notes folder.
        assert!(markdown_line(&n, &n.join("daily/not-yet.md"), &img).is_ok());
        assert!(markdown_line(&n, &n.join("x.txt"), &img).is_err());
        assert!(markdown_line(&n, &n.join("../outside.md"), &img).is_err());
    }

    #[test]
    fn links_resolve_only_inside_the_notes_folder() {
        let (t, n) = setup();
        let f = save_bytes(&n, "a b.png", b"x").unwrap();
        let note = n.join("daily/2026-11-15.md");
        assert_eq!(
            resolve_link(&n, &note, "../attachments/a%20b.png").unwrap(),
            f
        );
        assert_eq!(
            resolve_link(&n, &n.join("Trip.md"), "attachments/a%20b.png").unwrap(),
            f
        );

        fs::write(t.path().join("secret.txt"), "x").unwrap();
        std::os::unix::fs::symlink(t.path().join("secret.txt"), n.join(DIR).join("link.txt"))
            .unwrap();
        for bad in [
            "../../secret.txt",
            "../../../secret.txt",
            "/etc/hosts",
            "file:///etc/hosts",
            "https://example.com/x.png",
            "attachments/link.txt",
        ] {
            assert!(resolve_link(&n, &n.join("Trip.md"), bad).is_err(), "{bad}");
        }
        assert!(matches!(
            resolve_link(&n, &n.join("Trip.md"), "attachments/gone.png"),
            Err(PathError::NotFound)
        ));
        assert!(resolve_link(&n, &n.join("Trip.md"), "attachments/%ZZ.png").is_err());
    }

    #[test]
    fn data_urls_only_for_images_up_to_the_limit() {
        let (_t, n) = setup();
        let png = save_bytes(&n, "x.png", b"\x89PNG").unwrap();
        assert_eq!(data_url(&png).unwrap(), "data:image/png;base64,iVBORw==");
        let pdf = save_bytes(&n, "x.pdf", b"%PDF").unwrap();
        assert!(data_url(&pdf).is_err());
        let big = n.join(DIR).join("big.png");
        fs::File::create(&big)
            .unwrap()
            .set_len(MAX_SHOW + 1)
            .unwrap();
        assert!(data_url(&big).is_err());
    }

    #[test]
    fn only_documents_open_in_an_app() {
        for ok in ["a.pdf", "a.PNG", "a.docx", "a.key", "a.mov"] {
            assert_eq!(open_with(Path::new(ok)), OpenWith::App, "{ok}");
        }
        for finder in [
            "a.app",
            "a.command",
            "a.sh",
            "a",
            "a.exe",
            "a.pkg",
            "a.dmg",
            "a.workflow",
        ] {
            assert_eq!(open_with(Path::new(finder)), OpenWith::Finder, "{finder}");
        }
    }

    #[test]
    fn attach_paths_reports_each_failure_and_keeps_the_rest() {
        let (t, n) = setup();
        let a = t.path().join("a.pdf");
        fs::write(&a, "x").unwrap();
        let got = attach_paths(
            &n,
            &n.join("Trip.md"),
            &[a.clone(), t.path().join("gone.png"), t.path().to_path_buf()],
        )
        .unwrap();
        assert_eq!(got.lines, ["[a.pdf](attachments/a.pdf)"]);
        assert_eq!(got.errors.len(), 2);
        // A bad note copies nothing.
        assert!(attach_paths(&n, &t.path().join("outside.md"), &[a]).is_err());
        assert_eq!(names(&n.join(DIR)), ["a.pdf"]);
    }

    #[test]
    fn tickets_are_single_use_and_expire() {
        let t = Tickets::default();
        let now = Instant::now();
        let a = t.issue(vec![PathBuf::from("/x")], now);
        assert_eq!(t.take(a, now), Some(vec![PathBuf::from("/x")]));
        assert_eq!(t.take(a, now), None, "used");
        let b = t.issue(vec![PathBuf::from("/y")], now);
        assert_eq!(t.take(b, now + TICKET_LIFE), None, "expired");
        assert_eq!(t.take(999, now), None, "unknown");
    }
}
