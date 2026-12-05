//! Reads the signed-in GitHub login from `gh`'s config for the status bar. Privacy-critical:
//! file read only (no process, no network), returns the login name only, never the token
//! (enforced by `tests/privacy_config.rs`).
use std::path::PathBuf;

/// `$GH_CONFIG_DIR/hosts.yml`, else `$HOME/.config/gh/hosts.yml`.
fn hosts_path() -> Option<PathBuf> {
    let dir = match std::env::var_os("GH_CONFIG_DIR") {
        Some(d) if !d.is_empty() => PathBuf::from(d),
        _ => PathBuf::from(std::env::var_os("HOME")?).join(".config/gh"),
    };
    Some(dir.join("hosts.yml"))
}

/// Line scan (no YAML crate): the `user:` key of the `github.com:` block. Nested keys such as
/// the `users:` map sit deeper, so only the 4-space `user:` line counts.
pub fn login_from_hosts(text: &str) -> Option<String> {
    let mut in_github = false;
    for line in text.lines() {
        if !line.starts_with(' ') && line.ends_with(':') {
            in_github = line == "github.com:";
        } else if in_github {
            if let Some(v) = line.strip_prefix("    user:") {
                let v = v.trim();
                return (!v.is_empty()).then(|| v.to_string());
            }
        }
    }
    None
}

/// `None` on any problem (no file, unreadable, signed out): the status bar then offers sign-in.
#[tauri::command]
pub fn github_login() -> Option<String> {
    login_from_hosts(&std::fs::read_to_string(hosts_path()?).ok()?)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_github_com_user() {
        let t = "github.com:\n    git_protocol: https\n    users:\n        octo:\n    user: octo\n";
        assert_eq!(login_from_hosts(t), Some("octo".into()));
    }
    #[test]
    fn ignores_other_hosts() {
        let t = "ghe.corp.com:\n    user: work\ngithub.com:\n    user: octo\n";
        assert_eq!(login_from_hosts(t), Some("octo".into()));
        assert_eq!(login_from_hosts("ghe.corp.com:\n    user: work\n"), None);
    }
    #[test]
    fn none_when_missing_or_empty() {
        assert_eq!(login_from_hosts(""), None);
        assert_eq!(login_from_hosts("github.com:\n    git_protocol: https\n"), None);
        assert_eq!(login_from_hosts("github.com:\n    user: \n"), None);
    }
    #[test]
    fn never_returns_the_token() {
        let t = "github.com:\n    oauth_token: gho_secret\n    user: octo\n";
        assert_eq!(login_from_hosts(t), Some("octo".into()));
    }
}
