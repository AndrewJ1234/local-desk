import { shell } from "../shell/actions";
import { openPane } from "../shell/panes";

/** Typed into a new terminal by "Sign in to GitHub" (spec 2026-12-03-github-sign-in). `gh` does the
 *  login and keeps the token in the Keychain; the app itself makes no network call. Runs under
 *  /bin/sh so it works in any login shell. An existing git name/email is never overwritten. */
const SCRIPT = [
  'if ! command -v gh >/dev/null; then echo "GitHub CLI not found. Install it with: brew install gh"; exit 0; fi',
  "gh auth login --web --git-protocol https --hostname github.com && gh auth setup-git || exit 1",
  // Read once and stop on failure: an empty login would save "+@users.noreply.github.com" for good.
  "login=$(gh api user --jq .login) && id=$(gh api user --jq .id) || exit 1",
  '[ -n "$(git config --global user.name)" ] || git config --global user.name "$login"',
  '[ -n "$(git config --global user.email)" ] || git config --global user.email "$id+$login@users.noreply.github.com"',
  'echo "Signed in to GitHub."',
].join("; ");

export const GITHUB_SIGN_IN = `/bin/sh -c '${SCRIPT}'`;

export const githubLabel = (login: string | null) => (login ? `GitHub: ${login}` : "Sign in to GitHub");

export function signInToGitHub(): void {
  shell.switchWorkspace("code");
  openPane("code", { kind: "terminal", run: GITHUB_SIGN_IN });
}
