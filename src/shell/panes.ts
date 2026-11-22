import type { DockviewApi } from "dockview-react";
import type { WorkspaceId } from "../workspaces";
import type { SpaceColor } from "../browser/tabs";
import { insertIndex } from "../code/tabOrder";

export type PaneParams =
  | { kind: "terminal"; cwd?: string; title?: string; color?: SpaceColor }
  | { kind: "editor"; path: string; line?: number }
  | { kind: "graph"; focus?: string }
  | { kind: "timeline"; subject: string }
  | { kind: "newtab" }; // ⌘T in Notes: an empty tab; the next note opened takes its place

const apis = new Map<WorkspaceId, DockviewApi>();

export function registerWorkspaceApi(ws: WorkspaceId, api: DockviewApi): void {
  apis.set(ws, api);
}

export function unregisterWorkspaceApi(ws: WorkspaceId): void {
  apis.delete(ws);
}

// Every other dock of a workspace (one per code project); `apis` holds only the active one.
const extras = new Map<string, DockviewApi>();
const extraKey = (ws: WorkspaceId, key: string) => `${ws}\0${key}`;

export function registerExtraApi(ws: WorkspaceId, key: string, api: DockviewApi): void {
  extras.set(extraKey(ws, key), api);
}

export function unregisterExtraApi(ws: WorkspaceId, key: string): void {
  extras.delete(extraKey(ws, key));
}

function allApis(): Array<[WorkspaceId, DockviewApi]> {
  const out = [...apis];
  for (const [k, api] of extras) out.push([k.split("\0")[0] as WorkspaceId, api]);
  return out;
}

export function workspaceApi(ws: WorkspaceId): DockviewApi | undefined {
  return apis.get(ws);
}

/** The workspace whose layout holds `panelId` (editors use it to open links beside themselves). */
export function workspaceOf(panelId: string): WorkspaceId | undefined {
  for (const [ws, api] of allApis()) if (api.getPanel(panelId)) return ws;
  return undefined;
}

export function basename(path: string): string {
  return path.split("/").filter(Boolean).pop() ?? path;
}

/** A terminal tab's title: the owner's custom name wins; empty or missing means the folder name. */
export function terminalTitle(custom: string | undefined, cwd: string): string {
  return custom?.trim() || basename(cwd);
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
    case "newtab":
      return "New tab";
  }
}

/** Closes every editor of `path` in every workspace, without asking (the note is being trashed). */
export function closeEditors(path: string): void {
  for (const [, api] of allApis()) {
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
  // A note opened while an empty New tab is active goes in its place (like Obsidian).
  const active = api.activePanel;
  const blank =
    params.kind === "editor" && !position && (active?.params as PaneParams | undefined)?.kind === "newtab"
      ? active
      : undefined;
  if (params.kind === "editor") {
    const existing = api.panels.find((p) => {
      const x = p.params as PaneParams | undefined;
      return x?.kind === "editor" && x.path === params.path;
    });
    if (existing) {
      existing.api.setActive();
      if (params.line !== undefined) existing.api.updateParameters(params);
      blank?.api.close();
      return;
    }
  }
  const panel = api.addPanel({
    id: `${params.kind}-${Date.now()}-${seq++}`,
    component: params.kind,
    title: paneTitle(params),
    params,
    ...(position && { position: { direction: position } }),
    ...(blank && { position: { referencePanel: blank.id } }),
  });
  blank?.api.close();
  // Code file tabs sort like the file tree (spec 2026-11-22-code-tabs-by-folder).
  if (ws === "code" && params.kind === "editor" && !position && panel?.group) {
    const others = panel.group.panels.filter((p) => p !== panel);
    const index = insertIndex(
      others.map((p) => {
        const x = p.params as PaneParams | undefined;
        return { path: x?.kind === "editor" ? x.path : undefined };
      }),
      params.path,
    );
    if (panel.group.panels.indexOf(panel) !== index) panel.api.moveTo({ group: panel.group, index });
  }
}
