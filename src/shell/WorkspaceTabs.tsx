import { WORKSPACES, type WorkspaceId } from "../workspaces";

export function WorkspaceTabs(props: {
  active: WorkspaceId;
  onSelect: (ws: WorkspaceId) => void;
}) {
  return (
    <nav className="workspace-tabs" data-tauri-drag-region>
      {WORKSPACES.map((w) => (
        <button
          key={w.id}
          className={w.id === props.active ? "workspace-tab active" : "workspace-tab"}
          onClick={() => props.onSelect(w.id)}
        >
          {w.label}
        </button>
      ))}
    </nav>
  );
}
