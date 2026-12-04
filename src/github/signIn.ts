/** Typed into a new terminal by "Sign in to GitHub" (spec 2026-12-03-github-sign-in). `gh` does the
 *  login and keeps the token in the Keychain; the app itself makes no network call. Runs under
 *  /bin/sh so it works in any login shell. An existing git name/email is never overwritten. */
const SCRIPT = [
  'if ! command -v gh >/dev/null; then echo "GitHub CLI not found. Install it with: brew install gh"; exit 0; fi',
  "gh auth login --web --git-protocol https --hostname github.com && gh auth setup-git || exit 1",
  '[ -n "$(git config --global user.name)" ] || git config --global user.name "$(gh api user --jq .login)"',
  '[ -n "$(git config --global user.email)" ] || git config --global user.email "$(gh api user --jq .id)+$(gh api user --jq .login)@users.noreply.github.com"',
  'echo "Signed in to GitHub."',
].join("; ");

export const GITHUB_SIGN_IN = `/bin/sh -c '${SCRIPT}'`;
