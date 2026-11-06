import { useEffect, useRef, useState } from "react";
import { DockviewReact, type DockviewReadyEvent } from "dockview-react";
import "dockview-react/dist/styles/dockview.css";
import { WORKSPACES, type WorkspaceId } from "../workspaces";
import { loadActiveWorkspace, loadLayout, loadSidebar, saveActiveWorkspace, saveLayout, saveSidebar } from "./layoutStore";
import { registerWorkspaceApi, splitPane } from "./panes";
import { registerShellActions } from "./actions";
import { WorkspaceTabs } from "./WorkspaceTabs";
import { Placeholder } from "./Placeholder";
import { TerminalPane } from "../panes/TerminalPane";
import { EditorPane } from "../panes/EditorPane";
import { CodeSidebar } from "../sidebars/CodeSidebar";
import { NotesSidebar } from "../sidebars/NotesSidebar";
import { Today } from "../today/Today";
import { Palette } from "../palette/Palette";

const COMPONENTS = { terminal: TerminalPane, editor: EditorPane };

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

  return <DockviewReact components={COMPONENTS} onReady={onReady} className="dockview-theme-dark" />;
}

function Sidebar({ ws }: { ws: WorkspaceId }) {
  switch (ws) {
    case "code":
      return <CodeSidebar />;
    case "notes":
      return <NotesSidebar />;
    case "journal":
      return <Placeholder>Journal — coming in step 3</Placeholder>;
    case "finance":
      return <Placeholder>Finance — coming in step 4</Placeholder>;
    default:
      return null;
  }
}

export function Shell() {
  const [active, setActive] = useState<WorkspaceId>(loadActiveWorkspace);
  const [sidebars, setSidebars] = useState(
    () => Object.fromEntries(WORKSPACES.map((w) => [w.id, loadSidebar(w.id)])) as Record<WorkspaceId, boolean>,
  );
  const [paletteOpen, setPaletteOpen] = useState(false);
  const activeRef = useRef(active);
  activeRef.current = active;

  const switchTo = (ws: WorkspaceId) => {
    setActive(ws);
    saveActiveWorkspace(ws);
  };

  const toggleSidebar = () => {
    const ws = activeRef.current;
    setSidebars((prev) => {
      const next = { ...prev, [ws]: !prev[ws] };
      saveSidebar(ws, next[ws]);
      return next;
    });
  };

  useEffect(() => {
    registerShellActions({
      switchWorkspace: switchTo,
      activeWorkspace: () => activeRef.current,
      toggleSidebar,
      split: (direction) => {
        const ws = activeRef.current;
        if (ws === "code" || ws === "notes") splitPane(ws, direction);
      },
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey)) return;
      const n = Number(e.key);
      if (n >= 1 && n <= WORKSPACES.length) {
        e.preventDefault();
        switchTo(WORKSPACES[n - 1].id);
        return;
      }
      if (e.key.toLowerCase() === "b") {
        e.preventDefault();
        toggleSidebar();
      } else if (e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const showsSidebar = active !== "today" && sidebars[active];

  return (
    <div className="shell">
      <WorkspaceTabs active={active} onSelect={switchTo} />
      <div className="shell-main">
        {showsSidebar && (
          <aside className="sidebar">
            <Sidebar ws={active} />
          </aside>
        )}
        <div className="workspace-stack">
          {WORKSPACES.map((w) => (
            <section
              key={w.id}
              className={w.id === active ? "workspace active" : "workspace"}
              aria-hidden={w.id !== active}
            >
              {w.id === "today" ? (
                <Today />
              ) : w.id === "code" || w.id === "notes" ? (
                <WorkspaceDock ws={w.id} />
              ) : (
                <Sidebar ws={w.id} />
              )}
            </section>
          ))}
        </div>
      </div>
      <footer className="statusbar">
        ⌘K palette · ⌘B sidebar · ⌘⇧N capture · ⌘1–5 workspaces
      </footer>
      <Palette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
    </div>
  );
}
