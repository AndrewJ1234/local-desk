import { createContext, useContext, useEffect, useRef, useState } from "react";
import type { DockviewApi } from "dockview-react";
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
  codeLayoutKey,
  loadLayout,
  loadLayoutKey,
  migrateCodeLayout,
  loadSidebar,
  loadSidebarWidth,
  saveActiveWorkspace,
  saveLayout,
  saveLayoutKey,
  saveSidebar,
  saveSidebarWidth,
  sidebarDrag,
  sidebarLiveWidth,
} from "./layoutStore";
import { CheckMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu } from "@tauri-apps/api/menu";
import { basename, confirmClose, cycleTab, isPanelDirty, openPane, registerExtraApi, registerWorkspaceApi, terminalTitle, toggleBottomTerminal, unregisterExtraApi, unregisterWorkspaceApi, workspaceApi } from "./panes";
import { tabAction } from "./tabKeys";
import { emit } from "../lib/events";
import { addProject, loadProjects, projectName, removeProject, saveProjects, setColor, type Project } from "../code/projects";
import { SPACE_COLORS, type SpaceColor } from "../browser/tabs";
import { isSpaceColor } from "../code/tabColor";
import { tabHints } from "../code/tabOrder";
import { registerShellActions, shell } from "./actions";
import { WorkspaceTabs } from "./WorkspaceTabs";
import { TerminalPane } from "../panes/TerminalPane";
import { EditorPane } from "../panes/EditorPane";
import { formatNoteStats, useNoteStats } from "./noteStats";
import { stopProject } from "../code/lsp";
import { formatProblems, installHint, useEditorStatus, useLspHint } from "../code/editorStatus";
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
import { getSettings, menuBrowserKeys, onMenuApp, onMenuTab, screenWorkspace, setProjectDir } from "../lib/api";
import { SearchPanel, type SearchMode } from "../search/SearchPanel";
import type { Hit } from "../lib/api";

type SearchProps = {
  mode: SearchMode;
  onMode(m: SearchMode): void;
  onOpenThought(hit: Hit): void;
  onOpenSubject(subject: string): void;
};
import { GitSidebar } from "../sidebars/GitSidebar";
import { GitHubStatus } from "../github/GitHubStatus";
import { TerminalActions } from "./TerminalActions";
import { Icon } from "./Icon";
import { IconBar } from "./IconBar";
import { iconBarClick, iconsFor, panelKeyWorkspace, type SidebarPanel } from "./iconBarClick";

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

/** The Code project folder, for file tab folder hints; undefined outside Code (no hints). */
export const TabRoot = createContext<string | undefined>(undefined);

/** "ui/" for a Code file tab (nearest folder; more when two tabs would read the same). */
function useFolderHint(props: IDockviewPanelHeaderProps): { hint: string; rel?: string } {
  const root = useContext(TabRoot);
  const p = props.params as { kind?: string; path?: string } | undefined;
  const path = root !== undefined && p?.kind === "editor" ? p.path : undefined;
  const [, bump] = useState(0);
  useEffect(() => {
    if (!path) return;
    const api = props.containerApi;
    const again = () => bump((n) => n + 1);
    const offs = [api.onDidAddPanel(again), api.onDidRemovePanel(again), api.onDidMovePanel(again)];
    return () => offs.forEach((o) => o.dispose());
  }, [path, props.containerApi]);
  if (!path) return { hint: "" };
  const peers = props.api.group.panels.flatMap((x) => {
    const q = x.params as { kind?: string; path?: string } | undefined;
    return q?.kind === "editor" && q.path ? [q.path] : [];
  });
  const base = root ? root.replace(/\/?$/, "/") : "";
  return {
    hint: tabHints(peers, root || undefined).get(path) ?? "",
    rel: base && path.startsWith(base) ? path.slice(base.length) : path,
  };
}

/** Default tab whose × (and middle-click) asks before closing an editor with unsaved changes. */
function GuardedTab(props: IDockviewPanelHeaderProps) {
  const marker = useRef<HTMLSpanElement>(null);
  const [renaming, setRenaming] = useState(false);
  const { hint, rel } = useFolderHint(props);
  const terminal = (props.params as { kind?: string } | undefined)?.kind === "terminal";
  const saveName = (name: string) => {
    setRenaming(false);
    const p = props.params as { cwd?: string };
    props.api.updateParameters({ ...p, title: name.trim() });
    props.api.setTitle(terminalTitle(name, p.cwd ?? ""));
  };
  const own = (props.params as { color?: unknown } | undefined)?.color;
  const showMenu = async () => {
    const rename = await MenuItem.new({ text: "Rename Tab…", action: () => setRenaming(true) });
    // undefined removes the key (dockview), so the tab follows the project color again.
    const pick = (color: SpaceColor | undefined, text: string) =>
      CheckMenuItem.new({ text, checked: own === color, action: () => props.api.updateParameters({ color }) });
    const colors = await Submenu.new({
      text: "Color",
      items: [
        await pick(undefined, "Project Color"),
        await PredefinedMenuItem.new({ item: "Separator" }),
        ...(await Promise.all(
          (Object.keys(SPACE_COLORS) as SpaceColor[]).map((c) => pick(c, c[0].toUpperCase() + c.slice(1))),
        )),
      ],
    });
    // ponytail: menus are not closed: closing right after popup() can drop the click; a few small resources per click.
    await (await Menu.new({ items: [rename, colors] })).popup();
  };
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
    <span
      ref={marker}
      style={{ display: "contents" }}
      title={rel}
      onContextMenu={
        terminal
          ? (e) => {
              e.preventDefault();
              void showMenu().catch((err) => console.error("tab menu", err));
            }
          : undefined
      }
    >
      {terminal && (
        <span
          className="tab-tint"
          style={isSpaceColor(own) ? { ["--tab-color" as string]: SPACE_COLORS[own] } : undefined}
        />
      )}
      {renaming ? (
        <input
          className="tab-rename"
          autoFocus
          defaultValue={props.api.title}
          aria-label="Tab name"
          onFocus={(e) => e.currentTarget.select()}
          onBlur={() => setRenaming(false)}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === "Enter") saveName(e.currentTarget.value);
            else if (e.key === "Escape") setRenaming(false);
          }}
        />
      ) : (
        <>
          {hint && <span className="tab-dir">{hint}</span>}
          <DockviewDefaultTab {...props} closeActionOverride={() => void close()} />
        </>
      )}
    </span>
  );
}

type DockProps = {
  ws: WorkspaceId;
  /** Per-project layout key (code); without it the workspace's own layout is used. */
  layoutKey?: string;
  color?: string;
  hidden?: boolean;
  defaultCwd?: string;
  /** Called with the dock's api when it is ready; default registers it as the workspace's api. */
  onApi?: (api: DockviewApi) => void;
};

function WorkspaceDock({ ws, layoutKey, color, hidden, defaultCwd, onApi }: DockProps) {
  const timer = useRef<number | undefined>(undefined);
  const wrap = useRef<HTMLDivElement>(null);
  const apiRef = useRef<DockviewApi | null>(null);

  const onReady = (event: DockviewReadyEvent) => {
    const api = event.api;
    apiRef.current = api;
    (onApi ?? ((a) => registerWorkspaceApi(ws, a)))(api);
    let restored = false;
    const saved = layoutKey ? loadLayoutKey(layoutKey) : loadLayout(ws);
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
        params: { kind: "terminal", cwd: defaultCwd },
      });
      api.addGroup({ direction: "right" });
    }
    api.onDidLayoutChange(() => {
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(
        () => (layoutKey ? saveLayoutKey(layoutKey, api.toJSON()) : saveLayout(ws, api.toJSON())),
        300,
      );
    });
  };

  useEffect(() => () => window.clearTimeout(timer.current), []);

  // After the dock's --project-color is set, so terminals read the new value.
  useEffect(() => {
    emit("project-color-changed");
  }, [color]);

  // A hidden dock keeps its size (see .project-dock.hidden); re-fit when it shows again.
  useEffect(() => {
    if (hidden) return;
    const el = wrap.current;
    if (el && el.clientWidth > 0) apiRef.current?.layout(el.clientWidth, el.clientHeight);
  }, [hidden]);

  return (
    <div
      ref={wrap}
      className={hidden ? "project-dock hidden" : "project-dock"}
      inert={hidden}
      style={{ ...(color ? { ["--project-color" as string]: color } : {}) }}
    >
      <TabRoot.Provider value={ws === "code" ? defaultCwd ?? "" : undefined}>
        <DockviewReact
          components={COMPONENTS}
          defaultTabComponent={GuardedTab}
          rightHeaderActionsComponent={TerminalActions}
          onReady={onReady}
          className="dockview-theme-dark"
        />
      </TabRoot.Provider>
    </div>
  );
}

/** Code status bar: problem counts (click opens the list), cursor, language, or a language server hint. */
function CodeStatus() {
  const s = useEditorStatus();
  const hint = useLspHint(s?.lang ?? null);
  if (!s) return null;
  return (
    <>
      {s.lang && (
        <button className="statusbar-text-btn" title="Show problems (⌘⇧M)" onMouseDown={(e) => e.preventDefault()} onClick={s.openProblems}>
          {formatProblems(s.errors, s.warnings)}
        </button>
      )}
      <span>{`Ln ${s.line}, Col ${s.col}`}</span>
      {s.lang && !hint && <span>{s.lang.name}</span>}
      {s.lang && hint && <span title={installHint(s.lang.language)}>{hint}</span>}
    </>
  );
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
  const noteStats = useNoteStats();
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
  const panelsRef = useRef(panels);
  panelsRef.current = panels;
  const sidebarsRef = useRef(sidebars);
  sidebarsRef.current = sidebars;

  // Open code projects: one dock each. `loaded` stays false until settings say which one is active.
  const [projects, setProjects] = useState<Project[]>([]);
  const [activeProject, setActiveProject] = useState<string | null>(null);
  const [projectsLoaded, setProjectsLoaded] = useState(false);
  const projectsRef = useRef(projects);
  const activeProjectRef = useRef(activeProject);
  const codeApis = useRef(new Map<string, DockviewApi>());

  const commitProjects = (list: Project[]) => {
    projectsRef.current = list;
    setProjects(list);
    saveProjects(list);
  };
  const commitActive = (path: string | null) => {
    activeProjectRef.current = path;
    setActiveProject(path);
    const api = path === null ? undefined : codeApis.current.get(path);
    if (api) registerWorkspaceApi("code", api);
    else if (path === null) unregisterWorkspaceApi("code");
  };

  // The only writer of the active project is set_project_dir; a folder that is gone is dropped.
  // `rethrow`: the open flow shows the Rust error to the owner; a stored project that is gone drops silently.
  const activate = async (path: string, dropOnFail = true, rethrow = false): Promise<string | null> => {
    let dir: string;
    try {
      dir = await setProjectDir(path);
    } catch (e) {
      if (rethrow) throw e;
      console.error("set_project_dir", e);
      if (dropOnFail && projectsRef.current.length > 1) {
        commitProjects(removeProject(projectsRef.current, path));
        codeApis.current.delete(path);
        unregisterExtraApi("code", path);
      }
      return null;
    }
    commitProjects(addProject(projectsRef.current, dir));
    commitActive(dir);
    emit("project-changed");
    return dir;
  };

  const closeProject = async (path: string) => {
    const list = projectsRef.current;
    const rest = removeProject(list, path);
    if (rest.length === list.length) return; // the last project stays
    const dirty = (codeApis.current.get(path)?.panels ?? []).some((p) => isPanelDirty(p.id));
    const ok = await confirmClose(dirty, async () => {
      const { ask } = await import("@tauri-apps/plugin-dialog");
      return ask(`“${projectName(path)}” has unsaved changes. Close it and lose them?`, {
        title: "Unsaved changes",
        kind: "warning",
        okLabel: "Close without saving",
        cancelLabel: "Cancel",
      });
    });
    if (!ok) return;
    commitProjects(rest);
    stopProject(path);
    codeApis.current.delete(path);
    unregisterExtraApi("code", path);
    if (activeProjectRef.current !== path) {
      emit("project-changed"); // file search drops its files
      return;
    }
    // Point "code" at a remaining dock now; then try projects in order until set_project_dir accepts one.
    commitActive(rest[0].path);
    for (const p of rest) if (await activate(p.path, false)) return;
    commitActive(null);
  };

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

  // ⌘⇧F in Code (or ⌘K "Search code…"): Code workspace, sidebar open on Search, in Code mode.
  const searchCode = () => {
    switchTo("code");
    setPanels((prev) => ({ ...prev, code: "search" }));
    setSidebarOpen("code", () => true);
    setSearchMode("code");
  };

  // Drag the sidebar's left edge to resize (it sits on the right); dragging it nearly shut closes it (⌘B reopens).
  const startResize = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const handle = e.currentTarget;
    const right = handle.parentElement!.getBoundingClientRect().right;
    handle.setPointerCapture(e.pointerId);
    document.body.classList.add("resizing");
    let width = sidebarWidth;
    const onMove = (ev: PointerEvent) => {
      width = right - ev.clientX;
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
    void getSettings()
      .then((s) => {
        const dir = s.project_dir;
        if (dir) migrateCodeLayout(dir);
        // A project whose folder is gone is dropped when it is switched to (activate). There is no
        // check here: list_dir is guarded to the notes folder and the active project only.
        const list = loadProjects(dir);
        projectsRef.current = list;
        setProjects(list);
        if (dir) commitActive(dir);
      })
      .catch((e) => console.error("get_settings", e))
      .finally(() => setProjectsLoaded(true));
    registerShellActions({
      switchProject: async (path) => {
        if (path !== activeProjectRef.current) await activate(path);
      },
      openProject: async () => {
        const { open } = await import("@tauri-apps/plugin-dialog");
        const dir = await open({ directory: true, multiple: false });
        return typeof dir === "string" ? activate(dir, false, true) : null;
      },
      closeProject,
      setProjectColor: (path, color) => commitProjects(setColor(projectsRef.current, path, color)),
      projects: () => ({ list: projectsRef.current, active: activeProjectRef.current }),
      switchWorkspace: switchTo,
      activeWorkspace: () => activeRef.current,
      toggleSidebar,
      openFilePalette: () => setFileOpen(true),
      searchNotes,
      searchCode,
      split: (direction) => {
        const ws = activeRef.current;
        const target = ws === "code" || ws === "notes" ? ws : "notes";
        switchTo(target);
        openPane(target, { kind: "terminal" }, direction);
      },
      toggleTerminal: () => {
        switchTo("code");
        // After React shows the Code dock (it is inert while hidden), so the focus lands.
        requestAnimationFrame(() => {
          const dock = workspaceApi("code");
          if (dock) toggleBottomTerminal(dock);
        });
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
      else if (id === "search-notes") (activeRef.current === "code" ? searchCode : searchNotes)();
      else if (id === "go-to-file") setFileOpen(true);
      else if (id === "toggle-terminal") shell.toggleTerminal();
      else if (id === "new-ai-terminal") {
        switchTo("code");
        void getSettings().then((s) => openPane("code", { kind: "terminal", run: s.ai_command }));
      }
      else if (id === "next-tab" || id === "prev-tab") {
        const dock = workspaceApi(activeRef.current);
        if (dock) cycleTab(dock, id === "next-tab" ? 1 : -1);
      }
      else if (id === "show-files" || id === "show-git") {
        const panel = id === "show-files" ? "files" : "git";
        const ws = panelKeyWorkspace(activeRef.current, panel);
        switchTo(ws);
        showPanel(ws, panel);
      }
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
  // Reads refs: the menu listener (⌘⇧E, ⌃⇧G) is registered once.
  function showPanel(ws: "code" | "notes", clicked: SidebarPanel) {
    if (ws === "notes" && clicked === "git") return;
    const next = iconBarClick(clicked, panelsRef.current[ws], sidebarsRef.current[ws]);
    setPanels((prev) => ({ ...prev, [ws]: next.panel }));
    setSidebarOpen(ws, () => next.open);
  }
  const clickIcon = (clicked: SidebarPanel) => {
    if (active === "code" || active === "notes") showPanel(active, clicked);
  };

  return (
    <div className="shell">
      <WorkspaceTabs active={active} onSelect={switchTo} />
      <div className="shell-main">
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
                w.id === "notes" ? (
                  <WorkspaceDock ws="notes" />
                ) : !projectsLoaded ? null : projects.length === 0 ? (
                  <WorkspaceDock ws="code" />
                ) : (
                  projects.map((p) => (
                    <WorkspaceDock
                      key={p.path}
                      ws="code"
                      layoutKey={codeLayoutKey(p.path)}
                      color={SPACE_COLORS[p.color]}
                      hidden={p.path !== activeProject}
                      defaultCwd={p.path}
                      onApi={(api) => {
                        codeApis.current.set(p.path, api);
                        registerExtraApi("code", p.path, api);
                        if (p.path === activeProjectRef.current) registerWorkspaceApi("code", api);
                      }}
                    />
                  ))
                )
              ) : w.id === "habits" ? (
                <HabitsView />
              ) : (
                <FinanceView />
              )}
            </section>
          ))}
        </div>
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
      </div>
      <footer className="statusbar">
        {hasIconBar ? (
          <IconBar panels={iconsFor(active)} active={sidebars[active] ? panels[active] : null} onClick={clickIcon} />
        ) : (
          <span />
        )}
        <div className="statusbar-right">
          <GitHubStatus />
          {active === "code" && <CodeStatus />}
          {active === "notes" && noteStats && <span>{formatNoteStats(noteStats)}</span>}
          {active === "code" && (
            <button
              className="icon-btn"
              aria-label="Toggle terminal"
              title="Terminal (⌃`)"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => shell.toggleTerminal()}
            >
              <Icon name="terminal" size={14} />
            </button>
          )}
          <DictationButton />
        </div>
      </footer>
      <DictationBar />
      <Palette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
      <FilePalette open={fileOpen} onClose={() => setFileOpen(false)} />
    </div>
  );
}
