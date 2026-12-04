# Sign in to GitHub (design)

**Why:** the owner wants commits under their name and access to all their GitHub repos from the app's terminal, without an in-app account (vision §4: no accounts). The app terminal is the owner's login shell, so `gh`'s own login (token in macOS Keychain) already covers it; the app only needs an easy way to start that login and to show who is signed in.

**Approaches:** A) palette command that runs `gh auth login` in a new terminal tab; B) status-bar item showing the signed-in account, click to sign in; C) both, A now, B after the status bar (PR #55) merges (picked). A full in-app OAuth login was rejected: it is an account, adds app network calls, and duplicates what `gh` does.

**Design, part A (now):**
- Palette command "Sign in to GitHub" opens a new terminal tab (Code workspace) and runs:
  - if `gh` is missing: print `GitHub CLI not found. Install it with: brew install gh` and stop;
  - else `gh auth login --web --git-protocol https && gh auth setup-git`;
  - then, only if empty, set git `user.name` to the GitHub login and `user.email` to the GitHub noreply address (`<id>+<login>@users.noreply.github.com`). An existing name/email is never overwritten.
- Terminal tabs gain an optional "first command" typed into the shell once after it starts. Not persisted: a restored tab does not rerun it.
- No new Rust code, no new network code in the app: `gh` runs in the owner's shell like any typed command.

**Design, part B (after #55):**
- Status bar shows `GitHub: <login>` or `Sign in to GitHub`; clicking either runs part A's command.
- Rust reads the login from `gh`'s config file (`$GH_CONFIG_DIR/hosts.yml`, else `~/.config/gh/hosts.yml`, the `user:` under `github.com`). File read only: no process, no network; the token is never read or returned.
- Refreshes when the window regains focus.

**Non-goals:** in-app OAuth, multiple-account switching UI, GitHub features inside the Git panel (it stays read-only), installing `gh` for the owner.

**Left to builder:** exact shell script text, how the first command reaches the pane (pane param vs. write after spawn), test shape.
