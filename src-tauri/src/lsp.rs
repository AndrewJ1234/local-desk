//! Language servers for the Code editor. Privacy-critical: this module spawns processes.
//! It starts only three known servers (`rust-analyzer`, `typescript-language-server`,
//! `pyright-langserver` or `basedpyright-langserver`), only in a project folder that passes
//! `validate_project_dir`, and relays their JSON-RPC messages to the main webview.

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
    candidates(language).iter().copied().find(|(p, _)| installed(p))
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
    fn server_table() {
        assert_eq!(server_for("rust", |_| true), Some(("rust-analyzer", &[][..])));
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
