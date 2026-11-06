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

/// Cargo.lock lists crates for every platform (tauri pulls reqwest only for Windows/Android),
/// so check the dependency graph resolved for the macOS targets this app ships on.
#[test]
fn macos_build_has_no_http_crates() {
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
                !HTTP_CRATES.contains(&name.as_str()),
                "{target}: build depends on {name}"
            );
        }
    }
}

#[test]
fn capture_window_capability_is_minimal() {
    let path = Path::new(ROOT).join("capabilities/capture.json");
    let cap: serde_json::Value = serde_json::from_str(&fs::read_to_string(path).unwrap()).unwrap();
    assert_eq!(cap["windows"], serde_json::json!(["capture"]));
    let perms: Vec<String> = cap["permissions"]
        .as_array()
        .unwrap()
        .iter()
        .map(|p| p.as_str().unwrap().to_string())
        .collect();
    assert_eq!(perms, vec!["core:default"]);
    for forbidden in ["fs:", "shell:", "dialog:", "http:", "terminal"] {
        assert!(
            !perms.iter().any(|p| p.contains(forbidden)),
            "capture window gains {forbidden}"
        );
    }
}
