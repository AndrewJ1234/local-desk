import * as api from "../lib/api";
import type { UpdateInfo } from "../lib/api";

export type UpdateState =
  | { kind: "idle" }
  | { kind: "checking" }
  | { kind: "current" }
  | { kind: "available"; info: UpdateInfo }
  | { kind: "installing" }
  | { kind: "error"; message: string };

const CHECK_FAILED = "Couldn't check for updates.";
const INSTALL_FAILED = "Couldn't install the update.";

export function updateText(s: UpdateState): string {
  switch (s.kind) {
    case "checking": return "Checking…";
    case "installing": return "Installing…";
    case "current": return "You're up to date.";
    case "available": return `Version ${s.info.version} is available.`;
    case "error": return s.message;
    default: return "";
  }
}

export async function runCheck(
  state: UpdateState,
  set: (s: UpdateState) => void,
  deps = { check: api.updateCheck },
): Promise<void> {
  if (state.kind === "checking" || state.kind === "installing") return;
  set({ kind: "checking" });
  try {
    const info = await deps.check();
    set(info ? { kind: "available", info } : { kind: "current" });
  } catch {
    set({ kind: "error", message: CHECK_FAILED });
  }
}

export async function runInstall(set: (s: UpdateState) => void, deps = { install: api.updateInstall }): Promise<void> {
  set({ kind: "installing" });
  try {
    await deps.install(); // the app restarts on success
  } catch {
    set({ kind: "error", message: INSTALL_FAILED });
  }
}

export async function checkFromPalette(
  deps: {
    check: () => Promise<UpdateInfo | null>;
    install: () => Promise<void>;
    ask: (msg: string, o: { okLabel: string; cancelLabel: string }) => Promise<boolean>;
    message: (msg: string) => Promise<unknown>;
  } = {
    check: api.updateCheck,
    install: api.updateInstall,
    ask: async (m, o) => (await import("@tauri-apps/plugin-dialog")).ask(m, o),
    message: async (m) => (await import("@tauri-apps/plugin-dialog")).message(m),
  },
): Promise<void> {
  let info: UpdateInfo | null;
  try {
    info = await deps.check();
  } catch {
    await deps.message(CHECK_FAILED);
    return;
  }
  if (!info) {
    await deps.message("You're up to date.");
    return;
  }
  const yes = await deps.ask(`Version ${info.version} is available.\n\n${info.notes ?? ""}`, {
    okLabel: "Install and restart",
    cancelLabel: "Not now",
  });
  if (!yes) return;
  try {
    await deps.install();
  } catch {
    await deps.message(INSTALL_FAILED);
  }
}
