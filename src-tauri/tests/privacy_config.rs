//! Privacy invariant: the UI webview has no network access (CSP + capabilities + deps).
use std::{fs, path::Path};

const ROOT: &str = env!("CARGO_MANIFEST_DIR");
const ALLOWED: &[&str] = &[
    "'self'",
    "'unsafe-inline'",
    "data:",
    "ipc:",
    "http://ipc.localhost",
];
const HTTP_CRATES: &[&str] = &["reqwest", "hyper", "ureq", "isahc", "surf", "attohttpc"];

fn read(rel: &str) -> String {
    fs::read_to_string(Path::new(ROOT).join(rel)).unwrap()
}

#[test]
fn csp_has_no_remote_sources() {
    let conf: serde_json::Value = serde_json::from_str(&read("tauri.conf.json")).unwrap();
    let csp = conf["app"]["security"]["csp"]
        .as_str()
        .expect("app.security.csp must be a string");
    let mut default_src = None;
    for directive in csp.split(';').map(str::trim).filter(|d| !d.is_empty()) {
        let mut parts = directive.split_whitespace();
        let name = parts.next().unwrap();
        let sources: Vec<&str> = parts.collect();
        for s in &sources {
            assert!(ALLOWED.contains(s), "{name}: disallowed source {s}");
            if *s == "'unsafe-inline'" {
                assert_eq!(
                    name, "style-src",
                    "'unsafe-inline' only allowed in style-src"
                );
            }
            if *s == "data:" {
                assert_eq!(name, "img-src", "data: only allowed in img-src");
            }
        }
        if name == "default-src" {
            default_src = Some(sources);
        }
    }
    assert_eq!(default_src.expect("default-src missing"), vec!["'self'"]);
}

#[test]
fn capabilities_grant_no_network() {
    let dir = Path::new(ROOT).join("capabilities");
    for entry in fs::read_dir(dir).unwrap() {
        let path = entry.unwrap().path();
        if path.extension().is_none_or(|e| e != "json") {
            continue;
        }
        let cap: serde_json::Value =
            serde_json::from_str(&fs::read_to_string(&path).unwrap()).unwrap();
        for p in cap["permissions"].as_array().unwrap() {
            let name = p.as_str().or_else(|| p["identifier"].as_str()).unwrap();
            assert!(
                !name.starts_with("http:"),
                "{}: network permission {name}",
                path.display()
            );
        }
    }
}

/// The one network call in the app is the owner-started model download (vision §6 exception).
/// Only `ureq` may be in the build, and only these files may use it, each with its own hosts:
/// the owner-started Whisper download, stock prices by ticker, weather by city, and news feeds (vision §6.2).
/// `Some(prefixes)`: every `https://` in the file must start with one of them. The model download follows
/// CDN redirects, so its hosts are checked by `host_allowed` and that module's own tests.
const ALLOWED_HTTP: &[&str] = &["ureq"];
const HTTP_MODULES: &[(&str, Option<&[&str]>)] = &[
    ("src/dictation/model.rs", None),
    (
        "src/markets/prices.rs",
        Some(&["https://query1.finance.yahoo.com/v8/finance/chart/"]),
    ),
    (
        "src/markets/weather.rs",
        Some(&[
            "https://geocoding-api.open-meteo.com/v1/search",
            "https://api.open-meteo.com/v1/forecast",
        ]),
    ),
    (
        "src/markets/news.rs",
        Some(&[
            "https://www.cnbc.com/id/20409666/device/rss/rss.html",
            "https://feeds.content.dowjones.io/public/rss/mw_topstories",
            "https://www.theverge.com/rss/index.xml",
            "https://feeds.arstechnica.com/arstechnica/index",
            "https://news.ycombinator.com/rss",
            "https://www.cnbc.com/id/10000664/device/rss/rss.html",
            "https://www.nerdwallet.com/blog/feed/",
            "https://feeds.bbci.co.uk/news/world/rss.xml",
            "https://feeds.npr.org/1004/rss.xml",
            "https://www.sciencedaily.com/rss/top.xml",
            "https://feeds.arstechnica.com/arstechnica/science",
            "https://www.theverge.com/rss/ai-artificial-intelligence/index.xml",
            "https://arstechnica.com/ai/feed/",
            "https://feeds.finance.yahoo.com/rss/2.0/headline",
        ]),
    ),
    // Local AI (vision §6.4): loopback Ollama only; never another host.
    ("src/markets/summary.rs", Some(&["http://127.0.0.1:11434/"])),
];

/// Cargo.lock lists crates for every platform (tauri pulls reqwest only for Windows/Android),
/// so check the dependency graph resolved for the macOS targets this app ships on.
#[test]
fn macos_build_http_only_in_allowed_modules() {
    for target in ["aarch64-apple-darwin", "x86_64-apple-darwin"] {
        let out = std::process::Command::new(env!("CARGO"))
            .args([
                "metadata",
                "--format-version",
                "1",
                "--locked",
                "--filter-platform",
                target,
            ])
            .current_dir(ROOT)
            .output()
            .unwrap();
        assert!(
            out.status.success(),
            "{}",
            String::from_utf8_lossy(&out.stderr)
        );
        let meta: serde_json::Value = serde_json::from_slice(&out.stdout).unwrap();
        let name_of = |id: &str| {
            meta["packages"]
                .as_array()
                .unwrap()
                .iter()
                .find(|p| p["id"] == id)
                .unwrap()["name"]
                .as_str()
                .unwrap()
                .to_string()
        };
        for node in meta["resolve"]["nodes"].as_array().unwrap() {
            let name = name_of(node["id"].as_str().unwrap());
            assert!(
                !HTTP_CRATES.contains(&name.as_str()) || ALLOWED_HTTP.contains(&name.as_str()),
                "{target}: build depends on {name}"
            );
        }
    }
    let mut stack = vec![Path::new(ROOT).join("src")];
    while let Some(dir) = stack.pop() {
        for entry in fs::read_dir(dir).unwrap() {
            let path = entry.unwrap().path();
            if path.is_dir() {
                stack.push(path);
            } else if path.extension().is_some_and(|e| e == "rs") {
                let rel = path
                    .strip_prefix(ROOT)
                    .unwrap()
                    .to_string_lossy()
                    .replace('\\', "/");
                let src = fs::read_to_string(&path).unwrap();
                match HTTP_MODULES.iter().find(|(m, _)| *m == rel) {
                    None => assert!(!src.contains("ureq"), "{rel} uses the HTTP client"),
                    Some((_, None)) => {}
                    Some((_, Some(prefixes))) => {
                        // Plain http is scanned only where the pins name a plain-http address
                        // (news.rs test samples use http links).
                        let schemes: &[&str] = if prefixes.iter().any(|p| p.starts_with("http://"))
                        {
                            &["https://", "http://"]
                        } else {
                            &["https://"]
                        };
                        for (i, _) in schemes.iter().flat_map(|s| src.match_indices(s)) {
                            assert!(
                                prefixes.iter().any(|p| src[i..].starts_with(p)),
                                "{rel} names a URL outside {prefixes:?}"
                            );
                        }
                    }
                }
            }
        }
    }
}

/// Exact grants per window. Changing a capability means changing this list in review.
const MAIN_PERMS: &[&str] = &[
    "core:default",
    // Title-bar strip (data-tauri-drag-region): drag moves the window, double-click zooms it.
    // Window geometry only; no data or network.
    "core:window:allow-start-dragging",
    "core:window:allow-internal-toggle-maximize",
    "dialog:allow-open",
    "dialog:allow-message",
    "dialog:allow-ask",
    "allow-get-settings",
    "allow-set-project-dir",
    "allow-list-dir",
    "allow-list-notes",
    "allow-read-text",
    "allow-write-text",
    "allow-create-note",
    "allow-trash-note",
    "allow-attach-bytes",
    "allow-attach-drop",
    "allow-attach-pick",
    "allow-attachment-data",
    "allow-open-attachment",
    "allow-list-files",
    "allow-search-code",
    // Read-only note index queries (search, backlinks/similar, map, timeline).
    "allow-search-thoughts",
    "allow-note-connections",
    "allow-thought-graph",
    "allow-subject-timeline",
    // Notes index, read only: which notes contain the page address (main window only).
    "allow-notes-with-text",
    "allow-capture",
    "allow-today-captures",
    "allow-today-path",
    "allow-term-spawn",
    "allow-term-write",
    "allow-term-resize",
    "allow-term-kill",
    "allow-set-capture-shortcut",
    // Dictation model: status, owner-started download/cancel, delete; dictation + nudge settings.
    "allow-model-status",
    "allow-model-download",
    "allow-model-cancel",
    "allow-model-delete",
    "allow-set-dictation-shortcut",
    "allow-set-ai-command",
    "allow-set-nudge",
    // Microphone on/off for dictation; only text comes back to the window.
    "allow-dictation-start",
    "allow-dictation-stop",
    // Habits: habit CRUD/marks, screen-time totals, pause, delete a day, block list, front workspace.
    "allow-habits-list",
    "allow-habit-save",
    "allow-habit-archive",
    "allow-habit-delete",
    "allow-habit-mark",
    "allow-habits-data",
    "allow-screen-pause",
    "allow-screen-delete-day",
    "allow-blocklist-get",
    "allow-blocklist-set",
    "allow-screen-workspace",
    // Finance: purchases, account names, budget. Local SQLite only.
    "allow-money-data",
    "allow-money-add",
    "allow-money-delete",
    "allow-money-accounts-set",
    "allow-money-budget-set",
    // Investing: trades in money.sqlite; refresh fetches prices in Rust by ticker only.
    "allow-invest-data",
    "allow-invest-add",
    "allow-invest-delete",
    "allow-invest-refresh",
    // Weather: city search and forecast fetched in Rust (city name / rounded coordinates only).
    "allow-weather-find-city",
    "allow-weather-set-cities",
    "allow-today-weather",
    // News: public RSS/Atom feeds fetched in Rust from fixed addresses (no personal data in a request).
    "allow-today-news",
    // Headlines per held stock: Yahoo's per-ticker feed; the only variable sent is a checked ticker symbol.
    "allow-ticker-news",
    // One-line summary per held stock: the local Ollama model on loopback; public inputs only.
    "allow-ticker-summary",
    // Browser: open/place/navigate the child webview; pages themselves get no grants.
    "allow-browser-open",
    "allow-browser-place",
    "allow-browser-go",
    "allow-browser-nav",
    "allow-browser-close",
    "allow-browser-focus-main",
    "allow-browser-visible",
    "allow-browser-data",
    "allow-browser-space-add",
    "allow-browser-space-rename",
    "allow-browser-space-delete",
    "allow-browser-tab-add",
    "allow-browser-tab-delete",
    "allow-browser-tab-seen",
    "allow-menu-browser-keys",
    "allow-browser-tab-keep",
    "allow-browser-adblock-site",
    "allow-browser-save",
    "allow-browser-page-delete",
    "allow-browser-folder-rename",
    "allow-browser-folder-delete",
    // Git panel: read-only git in the project folder (allow-list enforced by a test below).
    "allow-git-status",
    "allow-git-log",
    "allow-git-ignored",
    "allow-git-changes",
    // Reads the GitHub login name from gh's config; no token, no network.
    "allow-github-login",
    // Starts local language servers for open code projects (never the data folder); no network from the webview.
    "allow-lsp-start",
    "allow-lsp-send",
    "allow-lsp-stop",
];
const CAPTURE_PERMS: &[&str] = &["core:default", "allow-capture", "allow-hide-capture"];

fn capability(file: &str) -> serde_json::Value {
    serde_json::from_str(&read(&format!("capabilities/{file}"))).unwrap()
}

fn permissions(cap: &serde_json::Value) -> Vec<&str> {
    cap["permissions"]
        .as_array()
        .unwrap()
        .iter()
        .map(|p| p.as_str().expect("permissions must be plain identifiers"))
        .collect()
}

#[test]
fn capability_files_are_exactly_main_and_capture() {
    let mut files: Vec<String> = fs::read_dir(Path::new(ROOT).join("capabilities"))
        .unwrap()
        .map(|e| e.unwrap().file_name().to_string_lossy().into_owned())
        .collect();
    files.sort();
    assert_eq!(files, ["capture.json", "main.json"]);
    let conf: serde_json::Value = serde_json::from_str(&read("tauri.conf.json")).unwrap();
    assert!(
        conf["app"]["security"]["capabilities"].is_null(),
        "inline capabilities in tauri.conf.json bypass these checks"
    );
}

#[test]
fn main_window_capability_is_exact() {
    let cap = capability("main.json");
    assert!(
        cap["windows"].is_null(),
        "a window match grants every webview in it"
    );
    assert_eq!(cap["webviews"], serde_json::json!(["main"]));
    assert!(cap["remote"].is_null(), "remote URLs must not get IPC");
    assert_eq!(permissions(&cap), MAIN_PERMS);
}

/// The GitHub status reader only reads a file: no process, no network, no token.
#[test]
fn github_module_reads_login_only() {
    let src = read("src/github.rs");
    for banned in ["Command::", "ureq", "TcpStream", "oauth_token\")", "keyring"] {
        assert!(!src.contains(banned), "github.rs must not use {banned}");
    }
}

/// Language servers: roots are validated, events go to the main webview only, no network client.
#[test]
fn lsp_spawns_only_known_servers_and_emits_to_main() {
    let src = read("src/lsp.rs");
    let code = &src[..src.find("#[cfg(test)]").expect("test module")];
    assert!(code.contains("validate_project_dir"));
    assert!(code.contains("emit_to("));
    for banned in ["app.emit(", ".emit(\"lsp", "ureq", "TcpStream"] {
        assert!(!code.contains(banned), "lsp.rs must not use {banned}");
    }
}

/// `*` matches any run of characters, as in Tauri's capability patterns.
fn glob(pattern: &str, s: &str) -> bool {
    match pattern.split_once('*') {
        None => pattern == s,
        Some((head, tail)) => {
            s.starts_with(head)
                && (0..=s.len() - head.len()).any(|i| glob(tail, &s[head.len() + i..]))
        }
    }
}

/// Browser pages live in child webviews (`browser-<n>`) inside the main window. No capability
/// may reach them: not by webview label, and not by matching the window that holds them.
#[test]
fn no_capability_reaches_browser_webviews() {
    assert!(glob("browser-*", "browser-1") && !glob("main", "browser-1"));
    for file in ["main.json", "capture.json"] {
        let cap = capability(file);
        let labels = |key: &str| -> Vec<String> {
            cap[key]
                .as_array()
                .map(|a| a.iter().map(|v| v.as_str().unwrap().to_string()).collect())
                .unwrap_or_default()
        };
        for w in labels("windows") {
            assert!(
                !glob(&w, "main"),
                "{file}: window {w} grants the browser webviews"
            );
        }
        for w in labels("webviews") {
            assert!(
                !glob(&w, "browser-1"),
                "{file}: webview {w} matches a browser page"
            );
        }
        assert!(
            cap["remote"].is_null(),
            "{file}: remote URLs must not get IPC"
        );
    }
}

/// Pages get no app script and no app events: the only scripts are the fixed history calls,
/// and every event goes to the main webview by label.
#[test]
fn browser_module_scripts_and_events_are_fixed() {
    let mut files = vec![];
    rust_sources(&Path::new(ROOT).join("src/browser"), &mut files);
    for name in ["mod.rs", "tabs.rs", "adblock/mod.rs", "adblock/webkit.rs"] {
        assert!(
            files
                .iter()
                .any(|(f, _)| f.ends_with(&format!("src/browser/{name}")))
        );
    }
    for (f, src) in &files {
        for (i, _) in src.match_indices(".eval(") {
            let arg = &src[i + 6..];
            assert!(
                arg.starts_with("\"history.back()\")") || arg.starts_with("\"history.forward()\")"),
                "{f}: browser eval with a non-fixed script"
            );
        }
        assert!(
            !src.contains(".emit("),
            "{f}: browser events must use emit_to the main webview"
        );
        assert!(
            !src.contains("ureq"),
            "{f}: browser code must not use the network client"
        );
    }
    let src = read("src/browser/mod.rs");
    assert!(src.contains("EventTarget::webview(\"main\")"));
}

/// The ad-block lists are bundled files, never fetched: no HTTP client or URL loading in the
/// blocker, and the converter reads both lists with `include_str!`.
#[test]
fn adblock_lists_are_bundled_never_fetched() {
    let mut files = vec![];
    rust_sources(&Path::new(ROOT).join("src/browser/adblock"), &mut files);
    assert!(files.len() >= 3, "expected convert.rs, mod.rs, webkit.rs");
    for (f, src) in &files {
        for word in HTTP_CRATES
            .iter()
            .chain(&["http::", "NSURLSession", "NSURLConnection"])
        {
            assert!(!src.contains(word), "{f}: ad blocker uses {word}");
        }
    }
    let convert = read("src/browser/adblock/convert.rs");
    for list in ["easylist.txt", "easyprivacy.txt"] {
        assert!(
            convert.contains(&format!("include_str!(\"../../../adblock/{list}\")")),
            "{list} must be bundled with include_str!"
        );
    }
}

#[test]
fn capture_window_capability_is_minimal() {
    let cap = capability("capture.json");
    assert_eq!(cap["windows"], serde_json::json!(["capture"]));
    assert!(cap["remote"].is_null(), "remote URLs must not get IPC");
    let perms = permissions(&cap);
    assert_eq!(perms, CAPTURE_PERMS);
    for data_cmd in [
        "read-text",
        "write-text",
        "list-dir",
        "list-notes",
        "list-files",
        "create-note",
        "term-",
        "set-project-dir",
        "today-",
        "dialog:",
    ] {
        assert!(
            !perms.iter().any(|p| p.contains(data_cmd)),
            "capture window gains {data_cmd}"
        );
    }
}

/// Without the AppManifest command list in build.rs, Tauri lets every window call every
/// app command and the capability files above stop meaning anything.
#[test]
fn every_registered_command_needs_a_permission() {
    let build = read("build.rs");
    assert!(build.contains("AppManifest::new().commands(COMMANDS)"));
    let lib = read("src/lib.rs");
    let handler = lib
        .split("generate_handler![")
        .nth(1)
        .and_then(|s| s.split(']').next())
        .expect("generate_handler! not found");
    for cmd in handler.split(',').map(str::trim).filter(|c| !c.is_empty()) {
        let name = cmd.rsplit("::").next().unwrap();
        assert!(
            build.contains(&format!("\"{name}\"")),
            "{name} is registered but missing from build.rs COMMANDS"
        );
    }
}

/// Audio stays in memory: the capture and transcription modules never write files.
#[test]
fn audio_modules_do_not_touch_disk() {
    for f in ["src/dictation/audio.rs", "src/dictation/transcribe.rs"] {
        let src = read(f);
        for banned in ["std::fs", "fs::", "File::", "OpenOptions"] {
            assert!(!src.contains(banned), "{f} uses {banned}");
        }
    }
}

/// Every `.rs` file under `src/`, with its text.
fn rust_sources(dir: &Path, out: &mut Vec<(String, String)>) {
    for e in fs::read_dir(dir).unwrap() {
        let p = e.unwrap().path();
        if p.is_dir() {
            rust_sources(&p, out);
        } else if p.extension().is_some_and(|x| x == "rs") {
            out.push((
                p.to_string_lossy().into_owned(),
                fs::read_to_string(&p).unwrap(),
            ));
        }
    }
}

#[test]
fn git_runs_only_read_only_commands() {
    let mut files = vec![];
    rust_sources(&Path::new(ROOT).join("src"), &mut files);
    // (a) only git.rs starts git.
    for (path, text) in files.iter().filter(|(p, _)| !p.ends_with("/git.rs")) {
        assert!(
            !text.contains("Command::new(\"git") && !text.contains("bin/git\""),
            "{path} starts git; only src/git.rs may"
        );
    }
    let git = read("src/git.rs");
    // (b) the allow-list is exactly the spec's.
    let start = git.find("const SUBCOMMANDS").expect("SUBCOMMANDS const");
    let block = &git[start..start + git[start..].find("];").unwrap()];
    let listed: Vec<&str> = block.split('"').skip(1).step_by(2).collect();
    assert_eq!(
        listed,
        [
            "rev-parse",
            "symbolic-ref",
            "rev-list",
            "log",
            "for-each-ref",
            "worktree list",
            "check-ignore",
            "ls-files",
            "status"
        ]
    );
    // (c) no write or network subcommand appears as a string literal outside tests.
    let code = &git[..git.find("#[cfg(test)]\nmod tests").expect("test module")];
    for bad in [
        "fetch",
        "pull",
        "push",
        "clone",
        "remote",
        "ls-remote",
        "submodule",
        "commit",
        "checkout",
        "switch",
        "reset",
        "gc",
    ] {
        assert!(
            !code.contains(&format!("\"{bad}\"")),
            "git.rs uses \"{bad}\""
        );
    }
}
