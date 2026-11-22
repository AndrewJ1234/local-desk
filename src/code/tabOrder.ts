// Code tab order and folder hints: tabs sort like the file tree and show their nearest folder.

/** File-tree order: segment by segment, a folder before a file at the same depth, names case-insensitive. */
export function compareTreePaths(a: string, b: string): number {
  const x = a.split("/");
  const y = b.split("/");
  for (let i = 0; i < Math.min(x.length, y.length); i++) {
    if (x[i] === y[i]) continue;
    const xFile = i === x.length - 1;
    const yFile = i === y.length - 1;
    if (xFile !== yFile) return xFile ? 1 : -1;
    return x[i].localeCompare(y[i], undefined, { sensitivity: "base" }) || (x[i] < y[i] ? -1 : 1);
  }
  return x.length - y.length;
}

/** Where a new file tab goes in a group's tabs (no `path` = terminal or other): sorted among
 *  the file tabs, never after a terminal. */
export function insertIndex(tabs: Array<{ path?: string }>, path: string): number {
  let i = 0;
  while (i < tabs.length && tabs[i].path !== undefined && compareTreePaths(tabs[i].path!, path) < 0) i++;
  return i;
}

/** Folder hint per path ("ui/", "" for a file in `root`). Tabs that would read the same get one
 *  more folder each round until they differ or no folders are left. */
export function tabHints(paths: string[], root?: string): Map<string, string> {
  const base = root === undefined ? undefined : root.endsWith("/") ? root : root + "/";
  const items = [...new Set(paths)].map((path) => {
    const rel = base && path.startsWith(base) ? path.slice(base.length) : path;
    const parts = rel.split("/").filter(Boolean);
    const name = parts.pop() ?? "";
    return { path, name, folders: parts, depth: Math.min(1, parts.length) };
  });
  const hint = (it: (typeof items)[number]) => (it.depth ? it.folders.slice(-it.depth).join("/") + "/" : "");
  for (let changed = true; changed; ) {
    changed = false;
    const seen = new Map<string, typeof items>();
    for (const it of items) {
      const key = hint(it) + it.name;
      seen.set(key, [...(seen.get(key) ?? []), it]);
    }
    for (const group of seen.values()) {
      if (group.length < 2) continue;
      for (const it of group) {
        if (it.depth < it.folders.length) {
          it.depth++;
          changed = true;
        }
      }
    }
  }
  return new Map(items.map((it) => [it.path, hint(it)]));
}
