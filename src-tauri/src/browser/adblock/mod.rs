//! Ad blocker: bundled lists converted to WebKit content-blocker rules. No network, ever.
pub mod convert;

/// Tells the blocker which hosts have it switched off. Task 3 fills this in.
pub fn set_off_hosts(_app: &tauri::AppHandle, _hosts: Vec<String>) {}
