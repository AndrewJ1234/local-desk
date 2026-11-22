import type { GitChange } from "../lib/api";

export type ChangeKind = GitChange["kind"];

/** Each changed path's kind, and for each folder above one the strongest kind inside it. */
export interface GitMarks {
  files: Map<string, ChangeKind>;
  dirs: Map<string, ChangeKind>;
}

export const NO_MARKS: GitMarks = { files: new Map(), dirs: new Map() };

const RANK: Record<ChangeKind, number> = { "!": 3, D: 2, M: 1, A: 0, U: 0 };

/** Folder marks stop at `root` (the project folder): the root itself is never marked. */
export function gitMarks(changes: GitChange[], root: string): GitMarks {
  const files = new Map<string, ChangeKind>();
  const dirs = new Map<string, ChangeKind>();
  for (const c of changes) {
    files.set(c.path, c.kind);
    for (let d = c.path.slice(0, c.path.lastIndexOf("/")); d.startsWith(root + "/"); d = d.slice(0, d.lastIndexOf("/"))) {
      const had = dirs.get(d);
      if (had === undefined || RANK[c.kind] > RANK[had]) dirs.set(d, c.kind);
    }
  }
  return { files, dirs };
}

/** CSS class for a kind's color. */
export const markClass = (k: ChangeKind) => (k === "!" || k === "D" ? "git-del" : k === "M" ? "git-mod" : "git-new");
