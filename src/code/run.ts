import { termWrite, type Script } from "../lib/api";
import { openPane } from "../shell/panes";

/** The exact text typed into the shell: a fixed template per kind (names are already validated in Rust). */
export function commandFor(s: Script): string {
  return s.kind === "npm" ? `npm run ${s.name}`
    : s.kind === "cargo" ? `cargo ${s.name}`
    : s.kind === "sh" ? `./${s.name}`
    : `${s.kind} ${s.name}`; // pnpm, yarn, make
}

// Live run tabs: `${root}\0${dir}\0${command}` -> pty id. TerminalPane keeps it current.
const live = new Map<string, number>();
// Keys whose tab is open but whose pty has not spawned yet: a second click must not open another.
const pending = new Set<string>();

export const registerRunTab = (key: string, id: number): void => {
  pending.delete(key);
  live.set(key, id);
};
export const clearPendingRun = (key: string): void => void pending.delete(key);
/** Forgets a tab; a stale id (an older pty on the same key) is ignored. */
export const unregisterRunTab = (key: string, id: number): void => {
  if (live.get(key) === id) live.delete(key);
};

let last: { root: string; s: Script } | undefined;

export function runScript(root: string, s: Script): void {
  last = { root, s };
  const cmd = commandFor(s);
  const runKey = `${root}\0${s.dir}\0${cmd}`;
  if (pending.has(runKey)) return;
  const id = live.get(runKey);
  if (id !== undefined) {
    void termWrite(id, "\x03");
    void termWrite(id, cmd + "\r");
    return;
  }
  if (openPane("code", { kind: "terminal", cwd: s.dir ? `${root}/${s.dir}` : root, run: cmd, title: s.kind === "cargo" ? "cargo " + s.name : s.name, runKey })) pending.add(runKey);
}

export function runLast(): void {
  if (last) runScript(last.root, last.s);
}
