import { WORKSPACES, type WorkspaceId } from "../workspaces";
import { keyFor, runAppAction } from "./appActions";
import { Icon } from "./Icon";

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
      <button
        className="icon-btn workspace-settings"
        aria-label="Settings"
        title={`Settings (${keyFor("settings")})`}
        onClick={() => runAppAction("settings")}
      >
        <Icon name="gear" size={15} />
      </button>
    </nav>
  );
}
