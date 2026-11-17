import type { Entry } from "../lib/api";

/**
 * Re-lists the root and every expanded folder. Folders that can no longer be listed
 * (deleted, renamed) come back in `gone` so the caller can collapse them. Throws if the
 * root itself cannot be listed.
 */
export async function refreshTree(
  root: string,
  expanded: Iterable<string>,
  list: (dir: string) => Promise<Entry[]>,
): Promise<{ children: Record<string, Entry[]>; gone: string[] }> {
  const children: Record<string, Entry[]> = { [root]: await list(root) };
  const gone: string[] = [];
  await Promise.all(
    [...expanded].map(async (dir) => {
      try {
        children[dir] = await list(dir);
      } catch {
        gone.push(dir);
      }
    }),
  );
  return { children, gone };
}

export type IgnoredMap = Record<string, Set<string>>;

/** True if `path` is named in its parent's set, or any ancestor with a known set is ignored. */
export function isIgnored(map: IgnoredMap, path: string): boolean {
  for (let p = path; ; ) {
    const i = p.lastIndexOf("/");
    if (i <= 0) return false;
    const parent = p.slice(0, i);
    if (map[parent]?.has(p.slice(i + 1))) return true;
    p = parent;
  }
}

/**
 * Asks git which names are ignored in each dir. Parents go first (levels in parallel); dirs inside an ignored
 * folder are skipped (they inherit). Any failure means nothing is ignored in that dir.
 */
export async function loadIgnored(
  dirs: Iterable<string>,
  fetch: (dir: string) => Promise<string[]>,
  into: IgnoredMap = {},
): Promise<IgnoredMap> {
  const depth = (d: string) => d.split("/").length;
  const levels = new Map<number, string[]>();
  for (const d of dirs) levels.set(depth(d), [...(levels.get(depth(d)) ?? []), d]);
  for (const level of [...levels.keys()].sort((a, b) => a - b)) {
    // Dirs on one level cannot ignore each other, so ask git for them in parallel.
    const todo = levels.get(level)!.filter((d) => !isIgnored(into, d));
    const sets = await Promise.all(todo.map((d) => fetch(d).then((n) => new Set(n), () => new Set<string>())));
    todo.forEach((d, i) => (into[d] = sets[i]));
  }
  return into;
}
