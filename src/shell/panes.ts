import type { DockviewApi } from "dockview-react";
import type { WorkspaceId } from "../workspaces";

export type PaneParams =
  | { kind: "terminal"; cwd?: string }
  | { kind: "editor"; path: string; line?: number };

const apis = new Map<WorkspaceId, DockviewApi>();

export function registerWorkspaceApi(ws: WorkspaceId, api: DockviewApi): void {
  apis.set(ws, api);
}

export function workspaceApi(ws: WorkspaceId): DockviewApi | undefined {
  return apis.get(ws);
}

export function basename(path: string): string {
  return path.split("/").filter(Boolean).pop() ?? path;
}

let seq = 0;

export function openPane(ws: WorkspaceId, params: PaneParams): void {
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
    title: params.kind === "terminal" ? "Terminal" : basename(params.path),
    params,
  });
}

export function splitPane(ws: WorkspaceId, direction: "right" | "below"): void {
  const api = apis.get(ws);
  if (!api) return;
  api.addPanel({
    id: `terminal-${Date.now()}-${seq++}`,
    component: "terminal",
    title: "Terminal",
    params: { kind: "terminal" } satisfies PaneParams,
    position: { direction },
  });
}
