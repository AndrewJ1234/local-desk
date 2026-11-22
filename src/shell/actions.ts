import type { WorkspaceId } from "../workspaces";
import type { Project } from "../code/projects";
import type { SpaceColor } from "../browser/tabs";

export interface ShellActions {
  switchWorkspace(ws: WorkspaceId): void;
  activeWorkspace(): WorkspaceId;
  toggleSidebar(): void;
  openFilePalette(): void;
  searchNotes(): void;
  searchCode(): void;
  split(direction: "right" | "below"): void;
  /** ⌃`: switch to Code, then open, hide, show or focus the terminal under the file. */
  toggleTerminal(): void;
  switchProject(path: string): Promise<void>;
  openProject(): Promise<string | null>;
  closeProject(path: string): Promise<void>;
  setProjectColor(path: string, color: SpaceColor): void;
  projects(): { list: Project[]; active: string | null };
}

export const shell: ShellActions = {
  switchWorkspace: () => {},
  activeWorkspace: () => "today",
  toggleSidebar: () => {},
  openFilePalette: () => {},
  searchNotes: () => {},
  searchCode: () => {},
  split: () => {},
  toggleTerminal: () => {},
  switchProject: async () => {},
  openProject: async () => null,
  closeProject: async () => {},
  setProjectColor: () => {},
  projects: () => ({ list: [], active: null }),
};

export function registerShellActions(actions: ShellActions): void {
  Object.assign(shell, actions);
}

/** Opens a folder as a code project (added to the list and made active). */
export const openProjectFolder = () => shell.openProject();
