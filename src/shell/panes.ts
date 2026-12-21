import type { DockviewApi, DockviewGroupPanel } from "dockview-react";
import type { WorkspaceId } from "../workspaces";
import type { SpaceColor } from "../browser/tabs";
import { insertIndex } from "../code/tabOrder";

export type PaneParams =
  // below: made by ⌃`. run: typed into the shell once after it starts; never saved (see spawnedTerminalParams). runKey: the Run button's live-tab key, never saved.
  | { kind: "terminal"; cwd?: string; title?: string; color?: SpaceColor; below?: boolean; run?: string; runKey?: string }
  | { kind: "editor"; path: string; line?: number }
  | { kind: "graph"; focus?: string }
  | { kind: "timeline"; subject: string }
  | { kind: "newtab" } // ⌘T in Notes: an empty tab; the next note opened takes its place
  | { kind: "settings" }
  | { kind: "table" }
  | { kind: "home" }; // Notes home: folders | list | editor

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

type TerminalParams = Extract<PaneParams, { kind: "terminal" }>;

/** A started terminal's params: its real cwd, and `run` and `runKey` removed (dockview deletes
 *  keys set to `undefined`) so a restored layout never runs it again or claims a live run. */
export function spawnedTerminalParams(params: TerminalParams, cwd: string): TerminalParams {
  return { ...params, cwd, run: undefined, runKey: undefined };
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
    case "settings":
      return "Settings";
    case "table":
      return "Table";
    case "home":
      return "Notes";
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

export type OpenTab = { ws: "code" | "notes"; project?: string; id: string; title: string; path?: string };

/** Editor and terminal tabs in every Code project's dock and in Notes, each editor path once per dock (⌘K "Open tabs"). */
export function openTabs(): OpenTab[] {
  const docks: Array<{ ws: "code" | "notes"; project?: string; api: DockviewApi }> = [];
  for (const [k, api] of extras) {
    const [ws, project] = k.split("\0");
    if (ws === "code") docks.push({ ws: "code", project, api });
  }
  const code = apis.get("code");
  if (docks.length === 0 && code) docks.push({ ws: "code", api: code }); // no projects: the single Code dock
  const notes = apis.get("notes");
  if (notes) docks.push({ ws: "notes", api: notes });
  const out: OpenTab[] = [];
  for (const { ws, project, api } of docks) {
    const seen = new Set<string>();
    for (const p of api.panels) {
      const x = p.params as PaneParams | undefined;
      const at = { ws, ...(project ? { project } : {}), id: p.id };
      if (x?.kind === "terminal") out.push({ ...at, title: p.title || "Terminal" });
      else if (x?.kind === "editor" && !seen.has(x.path)) {
        seen.add(x.path);
        out.push({ ...at, title: basename(x.path), path: x.path });
      }
    }
  }
  return out;
}

/** Brings an `openTabs()` tab to the front of its dock (the caller switches project and workspace). */
export function showTab(t: OpenTab): void {
  const api = t.project ? extras.get(extraKey(t.ws, t.project)) : apis.get(t.ws);
  api?.getPanel(t.id)?.api.setActive();
}

/** Opens a pane in `ws`; with `position`, beside the active pane (split screen). */
/** Returns true if it added a panel. */
export function openPane(ws: WorkspaceId, params: PaneParams, position?: "right" | "below"): boolean {
  const api = apis.get(ws);
  if (!api) return false;
  if (params.kind === "settings" || params.kind === "table" || params.kind === "home") {
    const open = api.panels.find((p) => (p.params as PaneParams | undefined)?.kind === params.kind);
    if (open) {
      open.api.setActive();
      return false;
    }
  }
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
      return false;
    }
  }
  // From the ⌃` terminal, a file opens in the file group above, not among the terminals.
  const fromBelow =
    ws === "code" && params.kind === "editor" && !position && active !== undefined && isBelowTerminal(active.params);
  const home = fromBelow
    ? api.panels.find((p) => p.group !== active.group && (p.params as PaneParams | undefined)?.kind === "editor")?.group
    : undefined;
  const panel = api.addPanel({
    id: `${params.kind}-${Date.now()}-${seq++}`,
    component: params.kind,
    title: paneTitle(params),
    params,
    ...(position && { position: { direction: position } }),
    ...(blank && { position: { referencePanel: blank.id } }),
    ...(home && { position: { referenceGroup: home } }),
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
  return true;
}

const isBelowTerminal = (params: unknown): boolean => {
  const x = params as PaneParams | undefined;
  return x?.kind === "terminal" && x.below === true;
};

/** ⌃` in Code (spec 2026-11-22-code-tabs-by-folder): open a terminal under the file, or hide it
 *  (the file's group is maximized; the shell keeps running), show it again, or focus it. The
 *  terminal carries `below: true`, so one from a restored layout is reused. */
export function toggleBottomTerminal(api: DockviewApi): void {
  const term = api.panels.find((p) => isBelowTerminal(p.params));
  if (api.hasMaximizedGroup()) {
    api.exitMaximizedGroup();
    if (term) return term.api.setActive();
  }
  if (!term) {
    const anchor = api.activePanel;
    const params: PaneParams = { kind: "terminal", below: true };
    api.addPanel({
      id: `terminal-${Date.now()}-${seq++}`,
      component: "terminal",
      title: paneTitle(params),
      params,
      ...(anchor && { position: { referencePanel: anchor.id, direction: "below" } }),
      initialHeight: Math.round(api.height / 3),
    });
    return;
  }
  if (api.activePanel !== term) return term.api.setActive();
  const others = api.panels.filter((p) => p.group !== term.group);
  const file = others.find((p) => (p.params as PaneParams | undefined)?.kind === "editor") ?? others[0];
  if (!file) return; // the terminal is alone: nothing to give the space to
  const shown = file.group.activePanel ?? file;
  api.maximizeGroup(shown);
  shown.api.setActive();
}

/** ⌘⇧] / ⌘⇧[: the next or previous tab in the focused group, wrapping at the ends. */
export function cycleTab(api: DockviewApi, step: 1 | -1): void {
  const group = api.activeGroup;
  if (!group?.activePanel) return;
  const tabs = group.panels;
  const i = tabs.indexOf(group.activePanel);
  tabs[(i + step + tabs.length) % tabs.length].api.setActive();
}

/** Terminal header buttons (+, sparkle, split): a new terminal in `group`, or to its right, in
 *  the folder of the group's active terminal. `run` is typed into the new shell once. */
export function addTerminal(
  api: Pick<DockviewApi, "addPanel">,
  group: DockviewGroupPanel,
  opts: { run?: string; right?: boolean } = {},
): void {
  const cur = group.activePanel?.params as PaneParams | undefined;
  const params: PaneParams = {
    kind: "terminal",
    ...(cur?.kind === "terminal" && cur.cwd && { cwd: cur.cwd }),
    ...(opts.run && { run: opts.run }),
  };
  api.addPanel({
    id: `terminal-${Date.now()}-${seq++}`,
    component: "terminal",
    title: paneTitle(params),
    params,
    position: { referenceGroup: group, ...(opts.right && { direction: "right" as const }) },
  });
}
