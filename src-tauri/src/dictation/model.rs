//! Whisper model download. Privacy-critical: the app's only network call (vision §6 model-download
//! exception). Fixed URL, pinned hosts, pinned SHA-256; sends no personal data; runs only when the
//! owner starts it. The model lives in the app data folder, never in the notes data folder.
use sha2::{Digest, Sha256};
use std::fs;
use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};

const URL: &str = "https://huggingface.co/ggerganov/whisper.cpp/resolve/5359861c739e955e79d9a303bcbc70fb988958b1/ggml-small.en.bin";
pub const SIZE: u64 = 487_614_201;
const SHA256: &str = "c6138d6d58ecc8322097e0f987c32f1be8bb0a18532a3f88f734d1bbf9c41e5d";
const FILE: &str = "ggml-small.en.bin";
const MAX_REDIRECTS: usize = 5;

#[derive(serde::Serialize, Clone, Debug, PartialEq)]
#[serde(tag = "state", rename_all = "lowercase")]
pub enum ModelStatus {
    Missing,
    Ready,
    Downloading { done: u64, total: u64 },
}

/// HTTPS only; host is exactly `huggingface.co` or ends in `.hf.co` (its download CDN).
/// URLs with credentials or a port are refused.
pub fn host_allowed(url: &str) -> bool {
    let Some(rest) = url.strip_prefix("https://") else {
        return false;
    };
    let authority = rest.split(['/', '?', '#']).next().unwrap_or("");
    if authority.contains(['@', ':']) {
        return false;
    }
    let host = authority.to_ascii_lowercase();
    host == "huggingface.co" || (host.ends_with(".hf.co") && host.len() > ".hf.co".len())
}

pub fn model_path(app_data: &Path) -> PathBuf {
    app_data.join("models").join(FILE)
}

/// Streams the file through SHA-256 and compares with the pinned hash.
pub fn verify(path: &Path) -> io::Result<bool> {
    let mut f = fs::File::open(path)?;
    let mut h = Sha256::new();
    let mut buf = vec![0u8; 1 << 20];
    loop {
        let n = f.read(&mut buf)?;
        if n == 0 {
            break;
        }
        h.update(&buf[..n]);
    }
    let hex: String = h.finalize().iter().map(|b| format!("{b:02x}")).collect();
    Ok(hex == SHA256)
}

/// The hash is checked once, at download; here only the size, so startup stays fast.
pub fn ready_model(app_data: &Path) -> Option<PathBuf> {
    let p = model_path(app_data);
    (fs::metadata(&p).ok()?.len() == SIZE).then_some(p)
}

pub fn delete(app_data: &Path) -> io::Result<()> {
    match fs::remove_file(model_path(app_data)) {
        Err(e) if e.kind() != io::ErrorKind::NotFound => Err(e),
        _ => Ok(()),
    }
}

fn cleanup_partial(part: &Path) {
    let _ = fs::remove_file(part);
}

/// Downloads to `<model>.part`, verifies, then renames. Any failure or cancel removes the part file.
pub fn download(
    app_data: &Path,
    cancel: &AtomicBool,
    mut progress: impl FnMut(u64, u64),
) -> Result<PathBuf, String> {
    let path = model_path(app_data);
    let part = path.with_extension("bin.part");
    let r = fetch(&path, &part, cancel, &mut progress);
    if r.is_err() {
        cleanup_partial(&part);
    }
    r.map(|()| path)
}

fn fetch(
    path: &Path,
    part: &Path,
    cancel: &AtomicBool,
    progress: &mut impl FnMut(u64, u64),
) -> Result<(), String> {
    let agent: ureq::Agent = ureq::Agent::config_builder()
        .max_redirects(0) // each hop is checked against the pinned hosts below
        .user_agent("big-app")
        .build()
        .into();
    let mut url = URL.to_string();
    let mut resp = None;
    for _ in 0..=MAX_REDIRECTS {
        if !host_allowed(&url) {
            return Err(format!("refused download host: {url}"));
        }
        let r = agent.get(&url).call().map_err(|e| e.to_string())?;
        if r.status().is_redirection() {
            url = r
                .headers()
                .get("location")
                .and_then(|v| v.to_str().ok())
                .ok_or("redirect without a location")?
                .to_string();
            continue;
        }
        resp = Some(r);
        break;
    }
    let resp = resp.ok_or("too many redirects")?;
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    // ureq errors when the body reaches the limit, so allow one byte more; the hash check catches a wrong file.
    let mut body = resp.into_body().into_with_config().limit(SIZE + 1).reader();
    let mut out = fs::File::create(part).map_err(|e| e.to_string())?;
    let mut buf = vec![0u8; 1 << 16];
    let mut done = 0u64;
    loop {
        if cancel.load(Ordering::Relaxed) {
            return Err("cancelled".into());
        }
        let n = body.read(&mut buf).map_err(|e| e.to_string())?;
        if n == 0 {
            break;
        }
        out.write_all(&buf[..n]).map_err(|e| e.to_string())?;
        done += n as u64;
        progress(done, SIZE);
    }
    out.sync_all().map_err(|e| e.to_string())?;
    drop(out);
    if !verify(part).map_err(|e| e.to_string())? {
        return Err("downloaded model failed its checksum".into());
    }
    fs::rename(part, path).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_pinned_hosts_over_https() {
        assert!(host_allowed("https://huggingface.co/x"));
        assert!(host_allowed("https://us.aws.cdn.hf.co/x?a=b"));
        assert!(!host_allowed("http://huggingface.co/x"));
        assert!(!host_allowed("https://evil.com/x"));
        assert!(!host_allowed("https://hf.co.evil.com/x"));
        assert!(!host_allowed("https://huggingface.co.evil.com/x"));
        assert!(!host_allowed("https://user@evil.com/huggingface.co"));
        assert!(!host_allowed("https://evilhf.co/x"));
    }

    #[test]
    fn model_is_outside_the_data_folder() {
        let t = tempfile::tempdir().unwrap();
        let p = model_path(t.path());
        assert!(p.starts_with(t.path()));
        assert!(!p.starts_with(crate::paths::data_dir()));
    }

    #[test]
    fn wrong_content_fails_verification() {
        let t = tempfile::tempdir().unwrap();
        let f = t.path().join("m.bin");
        std::fs::write(&f, b"not a model").unwrap();
        assert!(!verify(&f).unwrap());
    }

    #[test]
    fn partial_file_is_removed() {
        let t = tempfile::tempdir().unwrap();
        let part = t.path().join("m.bin.part");
        std::fs::write(&part, b"half").unwrap();
        cleanup_partial(&part);
        assert!(!part.exists());
    }

    #[test]
    fn ready_only_with_full_size_file() {
        let t = tempfile::tempdir().unwrap();
        assert_eq!(ready_model(t.path()), None);
        let p = model_path(t.path());
        std::fs::create_dir_all(p.parent().unwrap()).unwrap();
        std::fs::write(&p, [0u8; 10]).unwrap();
        assert_eq!(ready_model(t.path()), None);
    }
}
