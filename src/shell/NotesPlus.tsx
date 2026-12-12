import type { IDockviewHeaderActionsProps } from "dockview-react";
import { Icon } from "./Icon";
import { openPane } from "./panes";

/** Notes tab bar: + right after the last tab (like Obsidian) opens the New tab page, same as ⌘T. */
export function NotesPlus({ group }: IDockviewHeaderActionsProps) {
  return (
    <div className="term-actions">
      <button className="term-action" title="New tab (⌘T)" aria-label="New tab" onClick={() => {
          // openPane adds to the active group: make it this one.
          group.api.setActive();
          openPane("notes", { kind: "newtab" });
        }}>
        <Icon name="plus" size={14} />
      </button>
    </div>
  );
}
