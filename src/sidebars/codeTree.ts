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
