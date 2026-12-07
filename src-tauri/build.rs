#[allow(dead_code)] // build only checks the file; the app reads every field
#[path = "src/app_actions.rs"]
mod app_actions;

// Listing the app commands makes Tauri require an explicit `allow-<command>` grant per
// window (capabilities/*.json). Without this list every window could call every command.
// The list is the union of the app grants (`allow-list-dir` -> `list_dir`) in all capability
// files, so a command name is written only in `generate_handler!` and the capability file.
// tests/privacy_config.rs checks that the registered and granted sets are equal.
fn granted_commands() -> Vec<String> {
    let mut out = vec![];
    for entry in std::fs::read_dir("capabilities").expect("capabilities dir") {
        let path = entry.expect("capabilities entry").path();
        if path.extension().is_none_or(|e| e != "json") {
            continue;
        }
        let cap: serde_json::Value =
            serde_json::from_str(&std::fs::read_to_string(&path).expect("read capability"))
                .expect("capability is JSON");
        for p in cap["permissions"].as_array().expect("permissions array") {
            if let Some(cmd) = p.as_str().and_then(|p| p.strip_prefix("allow-")) {
                out.push(cmd.replace('-', "_"));
            }
        }
    }
    out.sort();
    out.dedup();
    out
}

fn main() {
    println!("cargo:rerun-if-changed=../src/actions.json");
    println!("cargo:rerun-if-changed=src/app_actions.rs");
    println!("cargo:rerun-if-changed=capabilities");
    if let Err(e) = app_actions::parse(app_actions::SOURCE) {
        panic!("{e}");
    }
    // Leaked on purpose: the build script exits right after.
    let commands: &'static [&'static str] = granted_commands()
        .into_iter()
        .map(|c| &*c.leak())
        .collect::<Vec<&'static str>>()
        .leak();
    tauri_build::try_build(
        tauri_build::Attributes::new()
            .app_manifest(tauri_build::AppManifest::new().commands(commands)),
    )
    .expect("failed to run tauri-build");
}
