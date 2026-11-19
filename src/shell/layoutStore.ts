import type { SerializedDockview } from "dockview-react";
import { WORKSPACES, type WorkspaceId } from "../workspaces";

function storage(): Storage {
  return globalThis.localStorage;
}

export function saveLayout(ws: WorkspaceId, json: SerializedDockview): void {
  storage().setItem(`layout:${ws}`, JSON.stringify(json));
}

export function loadLayout(ws: WorkspaceId): SerializedDockview | null {
  const raw = storage().getItem(`layout:${ws}`);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as SerializedDockview;
  } catch {
    return null;
  }
}

export function saveActiveWorkspace(ws: WorkspaceId): void {
  storage().setItem("activeWorkspace", ws);
}

export function isWorkspaceId(value: string | null): value is WorkspaceId {
  return WORKSPACES.some((w) => w.id === value);
}

export function loadActiveWorkspace(): WorkspaceId {
  const raw = storage().getItem("activeWorkspace");
  return isWorkspaceId(raw) ? raw : "today";
}

export function saveSidebar(ws: WorkspaceId, open: boolean): void {
  storage().setItem(`sidebar:${ws}`, open ? "1" : "0");
}

export function loadSidebar(ws: WorkspaceId): boolean {
  return storage().getItem(`sidebar:${ws}`) !== "0";
}

const SIDEBAR_MIN = 160;
const SIDEBAR_MAX = 600;
const SIDEBAR_DEFAULT = 260;
const SIDEBAR_CLOSE_BELOW = 100;

const clampWidth = (w: number) => Math.min(SIDEBAR_MAX, Math.max(SIDEBAR_MIN, Math.round(w)));

/** Maps a dragged width to the width to show; dragging below 100px closes the sidebar. */
export function sidebarDrag(width: number): { close: boolean; width: number } {
  return { close: width < SIDEBAR_CLOSE_BELOW, width: clampWidth(width) };
}

/** Width shown while dragging: follows the pointer all the way to hidden (0). */
export function sidebarLiveWidth(width: number): number {
  return Math.min(SIDEBAR_MAX, Math.max(0, Math.round(width)));
}

export function saveSidebarWidth(width: number): void {
  storage().setItem("sidebarWidth", String(clampWidth(width)));
}

export function loadSidebarWidth(): number {
  const n = Number(storage().getItem("sidebarWidth"));
  return Number.isFinite(n) && n > 0 ? clampWidth(n) : SIDEBAR_DEFAULT;
}

export type TodayView = "compact" | "list";

export function saveTodayView(view: TodayView): void {
  storage().setItem("todayView", view);
}

export function loadTodayView(): TodayView {
  return storage().getItem("todayView") === "list" ? "list" : "compact";
}

export function saveLayoutKey(key: string, json: SerializedDockview): void {
  try {
    storage().setItem(key, JSON.stringify(json));
  } catch {
    // storage unavailable: layout just won't persist
  }
}

export function loadLayoutKey(key: string): SerializedDockview | null {
  try {
    const raw = storage().getItem(key);
    return raw ? (JSON.parse(raw) as SerializedDockview) : null;
  } catch {
    return null;
  }
}

export const codeLayoutKey = (path: string) => `layout:code:${path}`;

/** Moves the old single `layout:code` to this project's key, once (never overwrites). */
export function migrateCodeLayout(path: string): void {
  try {
    const old = storage().getItem("layout:code");
    if (old === null) return;
    if (storage().getItem(codeLayoutKey(path)) === null) storage().setItem(codeLayoutKey(path), old);
    storage().removeItem("layout:code");
  } catch {
    // storage unavailable: nothing to move
  }
}
