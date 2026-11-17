import { useEffect, useRef, useState } from "react";
import {
  DockviewDefaultTab,
  DockviewReact,
  type DockviewReadyEvent,
  type IDockviewPanelHeaderProps,
} from "dockview-react";
import "dockview-react/dist/styles/dockview.css";
import { WORKSPACES, type WorkspaceId } from "../workspaces";
import {
  loadActiveWorkspace,
  loadLayout,
  loadSidebar,
  loadSidebarWidth,
  saveActiveWorkspace,
  saveLayout,
  saveSidebar,
  saveSidebarWidth,
  sidebarDrag,
  sidebarLiveWidth,
} from "./layoutStore";
import { basename, confirmClose, isPanelDirty, openPane, registerWorkspaceApi, workspaceApi } from "./panes";
import { tabAction } from "./tabKeys";
import { emit } from "../lib/events";
import { registerShellActions } from "./actions";
import { WorkspaceTabs } from "./WorkspaceTabs";
import { TerminalPane } from "../panes/TerminalPane";
import { EditorPane } from "../panes/EditorPane";
import { GraphPane } from "../graph/GraphPane";
import { TimelinePane } from "../timeline/TimelinePane";
import { NewTabPane } from "../notes/NewTabPane";
import { CodeSidebar } from "../sidebars/CodeSidebar";
import { NotesSidebar } from "../sidebars/NotesSidebar";
import { Today } from "../today/Today";
import { Palette } from "../palette/Palette";
import { FilePalette } from "../palette/FilePalette";
import { DictationBar, DictationButton, useDictationBarShown } from "../dictation/Dictation";
import { HabitsView } from "../habits/HabitsView";
import { FinanceView } from "../money/FinanceView";
import { BrowserView } from "../browser/BrowserView";
import { menuBrowserKeys, onMenuApp, onMenuTab, screenWorkspace } from "../lib/api";
import { SearchPanel, type SearchMode } from "../search/SearchPanel";
import type { Hit } from "../lib/api";

type SearchProps = {
  mode: SearchMode;
  onMode(m: SearchMode): void;
  onOpenThought(hit: Hit): void;
  onOpenSubject(subject: string): void;
};
import { GitSidebar } from "../sidebars/GitSidebar";
import { IconBar } from "./IconBar";
import { iconBarClick, iconsFor, type SidebarPanel } from "./iconBarClick";

const COMPONENTS = {
  terminal: TerminalPane,
  editor: EditorPane,
  graph: GraphPane,
  timeline: TimelinePane,
  newtab: NewTabPane,
};

/** Closes a pane; an editor with unsaved changes asks first. Used by the tab's × and by ⌘W. */
async function closeAsking(api: IDockviewPanelHeaderProps["api"], params: unknown): Promise<void> {
  const ok = await confirmClose(isPanelDirty(api.id), async () => {
    const { ask } = await import("@tauri-apps/plugin-dialog");
    const path = (params as { path?: string } | undefined)?.path ?? api.title ?? "";
    return ask(`${basename(path)} has unsaved changes. Close it and lose them?`, {
      title: "Unsaved changes",
      kind: "warning",
      okLabel: "Close without saving",
      cancelLabel: "Cancel",
    });
  });
  if (ok) api.close();
}

/** Default tab whose × (and middle-click) asks before closing an editor with unsaved changes. */
function GuardedTab(props: IDockviewPanelHeaderProps) {
  const marker = useRef<HTMLSpanElement>(null);
  const close = () => closeAsking(props.api, props.params);
  // dockview closes a focused tab on Delete/Backspace from a bubble listener on the tab list,
  // calling panel.api.close() directly. The focused element is the role="tab" element, an
  // ancestor of our content, so a React handler inside it never sees the event. Listen on the
  // tab element itself: it is reached before the tab list, and stopPropagation hides the key.
  useEffect(() => {
    const tab = marker.current?.closest<HTMLElement>('[role="tab"]');
    if (!tab) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.target !== tab || (e.key !== "Delete" && e.key !== "Backspace")) return;
      e.preventDefault();
      e.stopPropagation();
      void close();
    };
    tab.addEventListener("keydown", onKey);
    return () => tab.removeEventListener("keydown", onKey);
  });
  return (
    <span ref={marker} style={{ display: "contents" }}>
      <DockviewDefaultTab {...props} closeActionOverride={() => void close()} />
    </span>
  );
}

function WorkspaceDock({ ws }: { ws: WorkspaceId }) {
  const timer = useRef<number | undefined>(undefined);

  const onReady = (event: DockviewReadyEvent) => {
    const api = event.api;
    registerWorkspaceApi(ws, api);
    let restored = false;
    const saved = loadLayout(ws);
    if (saved) {
      try {
        api.fromJSON(saved);
        restored = true;
      } catch {
        restored = false;
      }
    }
    if (!restored && ws === "code") {
      api.addPanel({
        id: "terminal-code-default",
        component: "terminal",
        title: "Terminal",
        params: { kind: "terminal" },
      });
      api.addGroup({ direction: "right" });
    }
    api.onDidLayoutChange(() => {
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => saveLayout(ws, api.toJSON()), 300);
    });
  };

  useEffect(() => () => window.clearTimeout(timer.current), []);

  return <DockviewReact
      components={COMPONENTS}
      defaultTabComponent={GuardedTab}
      onReady={onReady}
      className="dockview-theme-dark"
    />;
}

function Sidebar({ ws, panel, search }: { ws: WorkspaceId; panel?: SidebarPanel; search: SearchProps }) {
  if (panel === "search") return <SearchPanel {...search} />;
  switch (ws) {
    case "code":
      return panel === "git" ? <GitSidebar /> : <CodeSidebar />;
    case "notes":
      return <NotesSidebar />;
    default:
      return null;
  }
}

export function Shell() {
  const [active, setActive] = useState<WorkspaceId>(loadActiveWorkspace);
  const [sidebars, setSidebars] = useState(
    () => Object.fromEntries(WORKSPACES.map((w) => [w.id, loadSidebar(w.id)])) as Record<WorkspaceId, boolean>,
  );
  const [sidebarWidth, setSidebarWidth] = useState(loadSidebarWidth);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const dictationShown = useDictationBarShown();
  const [fileOpen, setFileOpen] = useState(false);
  const [panels, setPanels] = useState<{ code: SidebarPanel; notes: Exclude<SidebarPanel, "git"> }>({
    code: "files",
    notes: "files",
  });
  const [searchMode, setSearchMode] = useState<SearchMode>("files");
  const searchProps: SearchProps = {
    mode: searchMode,
    onMode: setSearchMode,
    onOpenThought: (h) => {
      switchTo("notes");
      openPane("notes", { kind: "editor", path: h.path, line: h.line });
    },
    onOpenSubject: (subject) => {
      switchTo("notes");
      openPane("notes", { kind: "timeline", subject });
    },
  };
  const activeRef = useRef(active);
  activeRef.current = active;

  const switchTo = (ws: WorkspaceId) => {
    setActive(ws);
    saveActiveWorkspace(ws);
  };

  // Screen time counts time in big-app per workspace (e.g. "big-app · Code").
  useEffect(() => {
    void screenWorkspace(WORKSPACES.find((w) => w.id === active)?.label ?? active);
    void menuBrowserKeys(active === "browser").catch((e) => console.error("menu_browser_keys", e));
  }, [active]);

  const setSidebarOpen = (ws: WorkspaceId, open: (prev: boolean) => boolean) => {
    setSidebars((prev) => {
      const next = { ...prev, [ws]: open(prev[ws]) };
      saveSidebar(ws, next[ws]);
      return next;
    });
  };

  const toggleSidebar = () => setSidebarOpen(activeRef.current, (open) => !open);

  // ⌘⇧F: Notes workspace, sidebar open on Search, in Text mode.
  const searchNotes = () => {
    switchTo("notes");
    setPanels((prev) => ({ ...prev, notes: "search" }));
    setSidebarOpen("notes", () => true);
    setSearchMode("text");
  };

  // Drag the sidebar's right edge to resize; dragging it nearly shut closes it (⌘B reopens).
  const startResize = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const handle = e.currentTarget;
    const left = handle.parentElement!.getBoundingClientRect().left;
    handle.setPointerCapture(e.pointerId);
    document.body.classList.add("resizing");
    let width = sidebarWidth;
    const onMove = (ev: PointerEvent) => {
      width = ev.clientX - left;
      setSidebarWidth(sidebarLiveWidth(width));
    };
    const onUp = () => {
      handle.removeEventListener("pointermove", onMove);
      handle.removeEventListener("pointerup", onUp);
      handle.removeEventListener("pointercancel", onUp);
      document.body.classList.remove("resizing");
      const result = sidebarDrag(width);
      if (result.close) {
        setSidebarWidth(sidebarWidth); // reopen at the width it had before this drag
        setSidebarOpen(activeRef.current, () => false);
      } else {
        setSidebarWidth(result.width); // a release between 100 and 160 snaps to 160
        saveSidebarWidth(result.width);
      }
    };
    handle.addEventListener("pointermove", onMove);
    handle.addEventListener("pointerup", onUp);
    handle.addEventListener("pointercancel", onUp);
  };

  useEffect(() => {
    registerShellActions({
      switchWorkspace: switchTo,
      activeWorkspace: () => activeRef.current,
      toggleSidebar,
      openFilePalette: () => setFileOpen(true),
      searchNotes,
      split: (direction) => {
        const ws = activeRef.current;
        const target = ws === "code" || ws === "notes" ? ws : "notes";
        switchTo(target);
        openPane(target, { kind: "terminal" }, direction);
      },
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // File → New Tab (⌘T) and Close Tab (⌘W), sent by the native menu (app_menu.rs).
  useEffect(() => {
    let off: (() => void) | undefined;
    let disposed = false;
    void onMenuTab((item) => {
      const ws = activeRef.current;
      switch (tabAction(ws, item)) {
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
        case "close-active": {
          const p = workspaceApi(ws)?.activePanel;
          if (p) void closeAsking(p.api, p.params);
          break;
        }
      }
    }).then((u) => (disposed ? u() : (off = u)));
    return () => {
      disposed = true;
      off?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // View items (⌘1–6, ⌘K, ⌘P, ⌘B, ⌘⇧F), sent by the native menu so they work while a web page has focus.
  useEffect(() => {
    let off: (() => void) | undefined;
    let disposed = false;
    void onMenuApp((id) => {
      const n = Number(id.replace("ws-", ""));
      if (id.startsWith("ws-") && n >= 1 && n <= WORKSPACES.length) switchTo(WORKSPACES[n - 1].id);
      else if (id === "sidebar") toggleSidebar();
      else if (id === "palette") setPaletteOpen(true);
      else if (id === "search-notes") searchNotes();
      else if (id === "go-to-file") setFileOpen(true);
    }).then((u) => (disposed ? u() : (off = u)));
    return () => {
      disposed = true;
      off?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const hasIconBar = active === "code" || active === "notes";
  const showsSidebar = hasIconBar && sidebars[active];
  const panel = hasIconBar ? panels[active] : undefined;
  const clickIcon = (clicked: SidebarPanel) => {
    if (!hasIconBar) return;
    const next = iconBarClick(clicked, panels[active], sidebars[active]);
    if (active === "notes" && next.panel === "git") return;
    setPanels((prev) => ({ ...prev, [active]: next.panel }));
    setSidebarOpen(active, () => next.open);
  };

  return (
    <div className="shell">
      <WorkspaceTabs active={active} onSelect={switchTo} />
      <div className="shell-main">
        {hasIconBar && <IconBar panels={iconsFor(active)} active={sidebars[active] ? panels[active] : null} onClick={clickIcon} />}
        {showsSidebar && (
          <aside className="sidebar" style={{ width: sidebarWidth, flexBasis: sidebarWidth }}>
            <div className="sidebar-content">
              <Sidebar ws={active} panel={panel} search={searchProps} />
            </div>
            <div
              className="sidebar-resizer"
              role="separator"
              aria-orientation="vertical"
              aria-label="Resize sidebar"
              onPointerDown={startResize}
            />
          </aside>
        )}
        <div className="workspace-stack">
          {WORKSPACES.map((w) => (
            <section
              key={w.id}
              className={w.id === active ? "workspace active" : "workspace"}
              aria-hidden={w.id !== active}
              inert={w.id !== active}
            >
              {w.id === "browser" ? (
                <BrowserView active={active === "browser"} covered={paletteOpen || fileOpen || dictationShown} />
              ) : w.id === "today" ? (
                <Today />
              ) : w.id === "code" || w.id === "notes" ? (
                <WorkspaceDock ws={w.id} />
              ) : w.id === "habits" ? (
                <HabitsView />
              ) : (
                <FinanceView />
              )}
            </section>
          ))}
        </div>
      </div>
      <footer className="statusbar">
        <span>⌘K palette · ⌘P go to file · ⌘B sidebar · ⌘⇧N capture · ⌥Space dictate · ⌘1–6 workspaces</span>
        <DictationButton />
      </footer>
      <DictationBar />
      <Palette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
      <FilePalette open={fileOpen} onClose={() => setFileOpen(false)} />
    </div>
  );
}
