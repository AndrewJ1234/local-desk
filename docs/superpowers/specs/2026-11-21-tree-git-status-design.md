# Git status in the Code file tree (2026-11-21)

Owner choice (2026-11-21): "git status in the file tree", look "Letter + tinted name".

- The Code tree marks changed files of the active project: **M** modified (amber), **U** untracked (green), **A** added / renamed to (green), **D** deleted (red), **!** conflict (red). The file name takes the color; the letter sits at the right end.
- A folder that holds a change (any depth, deleted files included) gets a small dot at the right end, in the color of its strongest change (conflict/deleted > modified > new).
- An untracked folder gets **U** like a file.
- Refreshes with the tree (file changes, project switch).

## Rust
- New read-only command `git_changes()`: `git status --porcelain=v1 -z --untracked-files=normal -- .` in the active project folder, paths made absolute from `rev-parse --show-toplevel`.
- `status` joins the git allow-list (`SUBCOMMANDS` + `tests/privacy_config.rs`). It cannot reach a remote or change the repo: the shared runner sets `GIT_OPTIONAL_LOCKS=0` (no index refresh write) and `core.fsmonitor=false`.
- Not a repository → empty list. Git missing → the existing "Git is not installed" error.

## Privacy
- Local only, read only, project folder only. No new network, no personal data.
