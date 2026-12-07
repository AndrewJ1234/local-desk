// What the File menu's New Tab (⌘T) and Close Tab (⌘W) do in each workspace.
import type { WorkspaceId } from "../workspaces";

/** The File menu's New Tab (⌘T) and Close Tab (⌘W) items. */
export type MenuItemId = "new-tab" | "close-tab";

export type TabAction = "new-terminal" | "new-blank-tab" | "close-active" | "browser-new-tab" | "browser-close-tab";

export function tabAction(ws: WorkspaceId, item: MenuItemId): TabAction | null {
  if (ws === "browser") return item === "close-tab" ? "browser-close-tab" : "browser-new-tab";
  if (ws !== "code" && ws !== "notes") return null;
  if (item === "close-tab") return "close-active";
  return ws === "code" ? "new-terminal" : "new-blank-tab";
}
