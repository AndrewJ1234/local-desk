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
/// The one other exception is the updater plugin (`tauri-plugin-updater`), which brings `reqwest` in
/// below itself only: no other part of the build may reach an HTTP crate except `ureq`, and no source
/// file may name `reqwest`. Its endpoint is pinned by `updater_endpoint_is_pinned`.
/// `Some(prefixes)`: every `https://` in the file must start with one of them. The model download follows
/// CDN redirects, so its hosts are checked by `host_allowed` and that module's own tests.
const ALLOWED_HTTP: &[&str] = &["ureq"];
const UPDATER_ENDPOINT: &str =
    "https://github.com/AndrewJ1234/local-desk/releases/latest/download/latest.json";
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
        let packages = meta["packages"].as_array().unwrap();
        let name_of = |id: &str| {
            packages.iter().find(|p| p["id"] == id).unwrap()["name"]
                .as_str()
                .unwrap()
                .to_string()
        };
        let nodes = meta["resolve"]["nodes"].as_array().unwrap();
        // Walk from the app root, never entering tauri-plugin-updater: its subtree may hold reqwest.
        let mut seen = std::collections::HashSet::new();
        let mut queue = vec![meta["resolve"]["root"].as_str().unwrap().to_string()];
        assert_eq!(name_of(&queue[0]), "big-app");
        while let Some(id) = queue.pop() {
            let name = name_of(&id);
            if name == "tauri-plugin-updater" || !seen.insert(id.clone()) {
                continue;
            }
            assert!(
                !HTTP_CRATES.contains(&name.as_str()) || ALLOWED_HTTP.contains(&name.as_str()),
                "{target}: build depends on {name}"
            );
            let node = nodes.iter().find(|n| n["id"] == id.as_str()).unwrap();
            for dep in node["dependencies"].as_array().unwrap() {
                queue.push(dep.as_str().unwrap().to_string());
            }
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
                assert!(!src.contains("reqwest"), "{rel} names reqwest");
                // Only the plain `app.updater()` path (pinned config) is allowed: no runtime
                // endpoint, header, proxy, client or key override. `.header(` etc. are also used by
                // ureq elsewhere, so they are banned only in files that mention the updater.
                assert!(!src.contains("updater_builder"), "{rel} uses updater_builder");
                if src.contains("updater") {
                    for banned in [
                        ".endpoints(",
                        ".header(",
                        ".headers(",
                        ".proxy(",
                        ".configure_client(",
                        ".pubkey(",
                    ] {
                        assert!(!src.contains(banned), "{rel} uses {banned} with the updater");
                    }
                }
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

#[test]
fn updater_endpoint_is_pinned() {
    let conf: serde_json::Value = serde_json::from_str(&read("tauri.conf.json")).unwrap();
    let u = &conf["plugins"]["updater"];
    assert_eq!(u["endpoints"], serde_json::json!([UPDATER_ENDPOINT]));
    assert!(u["pubkey"].as_str().is_some_and(|k| !k.is_empty()));
    let mut keys: Vec<&str> = u.as_object().unwrap().keys().map(String::as_str).collect();
    keys.sort();
    assert_eq!(keys, ["endpoints", "pubkey"], "updater config keys are pinned");
    // Only the release script asks for updater artifacts (they need the private signing key).
    assert!(conf["bundle"].get("createUpdaterArtifacts").is_none());
}

#[test]
fn main_capability_has_no_updater_grant() {
    for p in permissions(&capability("main.json")) {
        assert!(!p.starts_with("updater:"), "main grants {p}");
    }
}

/// Exact non-app grants of the main window. App command grants (`allow-<command>`) are
/// checked against `generate_handler!` by `registered_commands_equal_granted_commands`.
const MAIN_NON_APP_PERMS: &[&str] = &[
    "core:default",
    // Title-bar strip (data-tauri-drag-region): drag moves the window, double-click zooms it.
    // Window geometry only; no data or network.
    "core:window:allow-start-dragging",
    "core:window:allow-internal-toggle-maximize",
    "dialog:allow-open",
    "dialog:allow-message",
    "dialog:allow-ask",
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
    let non_app: Vec<&str> = permissions(&cap)
        .into_iter()
        .filter(|p| !p.starts_with("allow-"))
        .collect();
    assert_eq!(non_app, MAIN_NON_APP_PERMS);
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
        // The one page script is the fixed link cleaner (no IPC; see https.rs tests).
        for (i, _) in src.match_indices(".initialization_script") {
            assert!(
                src[i..].starts_with(".initialization_script(https::link_script())"),
                "{f}: browser page script other than the link cleaner"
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
    // Browser tabs are refused every site permission (camera, microphone, ...).
    // On its own line of a builder chain, so a commented-out call fails.
    assert!(
        src.lines()
            .any(|l| l.trim() == ".on_permission_request(|_, _| PermissionResponse::Deny)")
    );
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

/// The malware and scam lists are bundled files, checked on this Mac, never fetched.
#[test]
fn safety_lists_are_bundled_never_fetched() {
    let src = read("src/browser/safety.rs");
    for word in HTTP_CRATES
        .iter()
        .chain(&["http::", "NSURLSession", "NSURLConnection"])
    {
        assert!(!src.contains(word), "safety.rs uses {word}");
    }
    for list in ["urlhaus-filter-domains.txt", "phishing-filter-domains.txt"] {
        assert!(
            src.contains(&format!("include_str!(\"../../safety/{list}\")")),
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

/// `allow-list-dir` -> `list_dir`, over every capability file. Same mapping as build.rs.
fn granted_commands() -> Vec<String> {
    let mut out = vec![];
    for e in fs::read_dir(Path::new(ROOT).join("capabilities")).unwrap() {
        let name = e.unwrap().file_name().into_string().unwrap();
        if !name.ends_with(".json") {
            continue;
        }
        for p in permissions(&capability(&name)) {
            if let Some(cmd) = p.strip_prefix("allow-") {
                out.push(cmd.replace('-', "_"));
            }
        }
    }
    out.sort();
    out.dedup();
    out
}

/// build.rs turns the capability grants into the AppManifest command list. A command that is
/// registered but granted nowhere escapes Tauri's per-window ACL; a grant with no command is
/// dead config. Both must fail here.
#[test]
fn registered_commands_equal_granted_commands() {
    let build = read("build.rs");
    assert!(build.contains("AppManifest::new().commands("));
    let lib = read("src/lib.rs");
    // The per-group privacy rationale lives as `//` comments inside `generate_handler!` in
    // src/lib.rs; drop them so commas or brackets in the prose cannot break the parse.
    let tail = lib
        .split("generate_handler![")
        .nth(1)
        .expect("generate_handler! not found");
    let tail: String = tail
        .lines()
        .map(|l| l.split("//").next().unwrap())
        .collect::<Vec<_>>()
        .join("\n");
    let handler = tail.split(']').next().unwrap();
    let mut registered: Vec<String> = handler
        .split(',')
        .map(str::trim)
        .filter(|c| !c.is_empty())
        .map(|c| c.rsplit("::").next().unwrap().to_string())
        .collect();
    registered.sort();
    registered.dedup();
    let granted = granted_commands();
    let ungranted: Vec<_> = registered.iter().filter(|c| !granted.contains(c)).collect();
    let unregistered: Vec<_> = granted.iter().filter(|c| !registered.contains(c)).collect();
    assert!(
        ungranted.is_empty() && unregistered.is_empty(),
        "registered but granted nowhere: {ungranted:?}; granted but not registered: {unregistered:?}"
    );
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

/// Window geometry is saved and restored in Rust only; no webview may call the window-state plugin.
#[test]
fn no_capability_grants_window_state() {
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
                !name.starts_with("window-state:"),
                "{}: window-state grant {name}",
                path.display()
            );
        }
    }
}

/// The hardened runtime blocks the mic, Calendar/Reminders and Apple Events (screen time) without
/// these entitlements: macOS then denies silently and never lists the app in Privacy & Security.
/// The list is exact so no other access (camera, location, contacts…) slips in.
#[test]
fn entitlements_are_exactly_mic_calendar_and_apple_events() {
    let conf: serde_json::Value = serde_json::from_str(&read("tauri.conf.json")).unwrap();
    assert_eq!(conf["bundle"]["macOS"]["entitlements"], "Entitlements.plist");
    let plist = read("Entitlements.plist");
    let mut keys: Vec<&str> = plist
        .split("<key>")
        .skip(1)
        .map(|s| s.split("</key>").next().unwrap())
        .collect();
    keys.sort();
    assert_eq!(
        keys,
        [
            "com.apple.security.automation.apple-events",
            "com.apple.security.device.audio-input",
            "com.apple.security.personal-information.calendars",
        ]
    );
    assert_eq!(plist.matches("<true/>").count(), 3);
}
