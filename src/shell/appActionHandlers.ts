// What each File/View menu action does. Shell supplies the state-bound parts through ShellCtx.
import { getSettings } from "../lib/api";
import { emit } from "../lib/events";
import { runLast } from "../code/run";
import { WORKSPACES, type WorkspaceId } from "../workspaces";
import { panelKeyWorkspace, type SidebarPanel } from "./iconBarClick";
import { cycleTab, openPane, workspaceApi } from "./panes";
import { tabAction } from "./tabKeys";
import { zoomBy, zoomReset } from "./zoom";

export function settingsWorkspace(active: WorkspaceId): "code" | "notes" {
  return active === "code" ? "code" : "notes";
}

export interface ShellCtx {
  activeWorkspace(): WorkspaceId;
  switchTo(ws: WorkspaceId): void;
  toggleSidebar(): void;
  openPalette(): void;
  openFilePalette(): void;
  searchNotes(): void;
  searchCode(): void;
  toggleTerminal(): void;
  showPanel(ws: "code" | "notes", panel: SidebarPanel): void;
  closeActive(): void;
}

export function appActionHandlers(ctx: ShellCtx): Record<string, () => void> {
  const tab = (id: "new-tab" | "close-tab") => () => {
    switch (tabAction(ctx.activeWorkspace(), id)) {
      case "new-terminal":
        openPane("code", { kind: "terminal" });
        break;
      case "new-blank-tab":
        openPane("notes", { kind: "newtab" });
        break;
      case "browser-new-tab":
        emit("browser-new-tab");
        break;
      case "browser-close-tab":
        emit("browser-close-tab");
        break;
      case "close-active":
        ctx.closeActive();
        break;
    }
  };
  const showPanel = (panel: SidebarPanel) => () => {
    const ws = panelKeyWorkspace(ctx.activeWorkspace(), panel);
    ctx.switchTo(ws);
    ctx.showPanel(ws, panel);
  };
  const cycle = (step: 1 | -1) => () => {
    const dock = workspaceApi(ctx.activeWorkspace());
    if (dock) cycleTab(dock, step);
  };

  const h: Record<string, () => void> = {
    "new-file": () => {
      if (ctx.activeWorkspace() === "code") emit("new-file");
    },
    "new-tab": tab("new-tab"),
    "close-tab": tab("close-tab"),
    palette: ctx.openPalette,
    "go-to-file": ctx.openFilePalette,
    sidebar: ctx.toggleSidebar,
    "show-files": showPanel("files"),
    "show-git": showPanel("git"),
    "toggle-terminal": ctx.toggleTerminal,
    "new-ai-terminal": () => {
      ctx.switchTo("code");
      void getSettings().then((s) => openPane("code", { kind: "terminal", run: s.ai_command }));
    },
    "run-last": () => {
      ctx.switchTo("code");
      runLast();
    },
    "zoom-in": () => zoomBy(1),
    "zoom-out": () => zoomBy(-1),
    "zoom-reset": zoomReset,
    "next-tab": cycle(1),
    "prev-tab": cycle(-1),
    "search-notes": () => (ctx.activeWorkspace() === "code" ? ctx.searchCode : ctx.searchNotes)(),
  };
  h["settings"] = () => {
    const ws = settingsWorkspace(ctx.activeWorkspace());
    ctx.switchTo(ws);
    openPane(ws, { kind: "settings" });
  };
  WORKSPACES.forEach((w, i) => (h[`ws-${i + 1}`] = () => ctx.switchTo(w.id)));
  return h;
}
