import type { GitStatus } from "../lib/api";

/** Text lines of the push box. */
export function pushLines(s: Pick<GitStatus, "branch" | "upstream" | "ahead" | "behind" | "on_branch">): string[] {
  if (s.branch === null) return ["Detached · not on a branch"];
  if (!s.upstream) return [`Not on GitHub yet · ${s.on_branch} commit${s.on_branch === 1 ? "" : "s"} on this branch`];
  const lines: string[] = [];
  if (s.ahead > 0) lines.push(`↑ ${s.ahead} to push`);
  else if (s.behind === 0) lines.push("Up to date");
  lines.push(`→ ${s.upstream}`);
  if (s.behind > 0) lines.push(`↓ ${s.behind} behind`);
  return lines;
}
