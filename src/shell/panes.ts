import type { DockviewApi } from "dockview-react";
import type { WorkspaceId } from "../workspaces";

export type PaneParams =
  | { kind: "terminal"; cwd?: string }
  | { kind: "editor"; path: string; line?: number }
  | { kind: "graph"; focus?: string }
  | { kind: "timeline"; subject: string };

const apis = new Map<WorkspaceId, DockviewApi>();

export function registerWorkspaceApi(ws: WorkspaceId, api: DockviewApi): void {
  apis.set(ws, api);
}

export function workspaceApi(ws: WorkspaceId): DockviewApi | undefined {
  return apis.get(ws);
}

/** The workspace whose layout holds `panelId` (editors use it to open links beside themselves). */
export function workspaceOf(panelId: string): WorkspaceId | undefined {
  for (const [ws, api] of apis) if (api.getPanel(panelId)) return ws;
  return undefined;
}

export function basename(path: string): string {
  return path.split("/").filter(Boolean).pop() ?? path;
}

const dirtyPanels = new Set<string>();

/** Editors report unsaved changes here so the tab's close button can ask first. */
export function setPanelDirty(id: string, dirty: boolean): void {
  if (dirty) dirtyPanels.add(id);
  else dirtyPanels.delete(id);
}

export function isPanelDirty(id: string): boolean {
  return dirtyPanels.has(id);
}

/** Clean panels close at once; dirty ones only if the owner confirms. */
export async function confirmClose(
  dirty: boolean,
  ask: () => Promise<boolean>,
): Promise<boolean> {
  return !dirty || (await ask());
}

let seq = 0;

function paneTitle(p: PaneParams): string {
  switch (p.kind) {
    case "terminal":
      return "Terminal";
    case "editor":
      return basename(p.path);
    case "graph":
      return "Thought map";
    case "timeline":
      return p.subject;
  }
}

/** Closes every editor of `path` in every workspace, without asking (the note is being trashed). */
export function closeEditors(path: string): void {
  for (const api of apis.values()) {
    for (const p of [...api.panels]) {
      const x = p.params as PaneParams | undefined;
      if (x?.kind === "editor" && x.path === path) p.api.close();
    }
  }
}

/** Opens a pane in `ws`; with `position`, beside the active pane (split screen). */
export function openPane(ws: WorkspaceId, params: PaneParams, position?: "right" | "below"): void {
  const api = apis.get(ws);
  if (!api) return;
  if (params.kind === "editor") {
    const existing = api.panels.find((p) => {
      const x = p.params as PaneParams | undefined;
      return x?.kind === "editor" && x.path === params.path;
    });
    if (existing) {
      existing.api.setActive();
      if (params.line !== undefined) existing.api.updateParameters(params);
      return;
    }
  }
  api.addPanel({
    id: `${params.kind}-${Date.now()}-${seq++}`,
    component: params.kind,
    title: paneTitle(params),
    params,
    ...(position && { position: { direction: position } }),
  });
}
