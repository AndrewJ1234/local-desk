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
 * Asks git which names are ignored in each dir. Parents go first; dirs inside an ignored
 * folder are skipped (they inherit). Any failure means nothing is ignored in that dir.
 */
export async function loadIgnored(
  dirs: Iterable<string>,
  fetch: (dir: string) => Promise<string[]>,
  into: IgnoredMap = {},
): Promise<IgnoredMap> {
  for (const dir of [...dirs].sort((a, b) => a.length - b.length)) {
    if (isIgnored(into, dir)) continue;
    try {
      into[dir] = new Set(await fetch(dir));
    } catch {
      into[dir] = new Set();
    }
  }
  return into;
}
