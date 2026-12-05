import { expect, it } from "vitest";
import { GITHUB_SIGN_IN as s, githubLabel } from "./signIn";

it("runs under sh and stops early when gh is missing or login fails", () => {
  expect(s.startsWith("/bin/sh -c '")).toBe(true);
  expect(s.endsWith("'")).toBe(true);
  expect(s.slice(12, -1)).not.toContain("'"); // no nested single quotes
  expect(s).toContain("command -v gh");
  expect(s).toContain("GitHub CLI not found. Install it with: brew install gh");
  expect(s).toContain("gh auth login --web --git-protocol https --hostname github.com && gh auth setup-git || exit 1");
});

it("only fills an empty git name and email", () => {
  expect(s).toContain('[ -n "$(git config --global user.name)" ] || git config --global user.name');
  expect(s).toContain('[ -n "$(git config --global user.email)" ] || git config --global user.email');
  expect(s).toContain("@users.noreply.github.com");
});

it("stops before git config if the GitHub user cannot be read", () => {
  expect(s).toContain("login=$(gh api user --jq .login) && id=$(gh api user --jq .id) || exit 1");
  expect(s).toContain('git config --global user.email "$id+$login@users.noreply.github.com"');
});

it("labels the status bar item", () => {
  expect(githubLabel("octo")).toBe("GitHub: octo");
  expect(githubLabel(null)).toBe("Sign in to GitHub");
});
