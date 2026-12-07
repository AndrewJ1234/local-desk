import { termWrite, type Script } from "../lib/api";
import { openPane } from "../shell/panes";

/** The exact text typed into the shell: a fixed template per kind (names are already validated in Rust). */
export function commandFor(s: Script): string {
  const cmd =
    s.kind === "npm" ? `npm run ${s.name}`
    : s.kind === "cargo" ? `cargo ${s.name}`
    : s.kind === "sh" ? `./${s.name}`
    : `${s.kind} ${s.name}`; // pnpm, yarn, make
  return s.dir ? `cd ${s.dir} && ${cmd}` : cmd;
}

// Live run tabs: `${root}\0${command}` -> pty id. TerminalPane keeps it current.
const live = new Map<string, number>();

export const registerRunTab = (key: string, id: number): void => void live.set(key, id);
/** Forgets a tab; a stale id (an older pty on the same key) is ignored. */
export const unregisterRunTab = (key: string, id: number): void => {
  if (live.get(key) === id) live.delete(key);
};

let last: { root: string; s: Script } | undefined;

export function runScript(root: string, s: Script): void {
  last = { root, s };
  const cmd = commandFor(s);
  const runKey = `${root}\0${cmd}`;
  const id = live.get(runKey);
  if (id !== undefined) {
    void termWrite(id, "\x03");
    void termWrite(id, cmd + "\r");
    return;
  }
  openPane("code", { kind: "terminal", cwd: root, run: cmd, title: s.kind === "cargo" ? "cargo " + s.name : s.name, runKey });
}

export function runLast(): void {
  if (last) runScript(last.root, last.s);
}
