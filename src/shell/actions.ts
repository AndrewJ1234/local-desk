import type { WorkspaceId } from "../workspaces";
import { setProjectDir } from "../lib/api";
import { emit } from "../lib/events";

export interface ShellActions {
  switchWorkspace(ws: WorkspaceId): void;
  activeWorkspace(): WorkspaceId;
  toggleSidebar(): void;
  openFilePalette(): void;
  searchNotes(): void;
  split(direction: "right" | "below"): void;
}

export const shell: ShellActions = {
  switchWorkspace: () => {},
  activeWorkspace: () => "today",
  toggleSidebar: () => {},
  openFilePalette: () => {},
  searchNotes: () => {},
  split: () => {},
};

export function registerShellActions(actions: ShellActions): void {
  Object.assign(shell, actions);
}

export async function openProjectFolder(): Promise<string | null> {
  const { open } = await import("@tauri-apps/plugin-dialog");
  const dir = await open({ directory: true, multiple: false });
  if (typeof dir !== "string") return null;
  const path = await setProjectDir(dir);
  emit("project-changed");
  return path;
}
