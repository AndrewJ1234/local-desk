import { Icon } from "./Icon";
import { openPane } from "./panes";

/** Notes tab bar: + right after the last tab (like Obsidian) opens the New tab page, same as ⌘T. */
export function NotesPlus() {
  return (
    <div className="term-actions">
      <button className="term-action" title="New tab (⌘T)" aria-label="New tab" onClick={() => openPane("notes", { kind: "newtab" })}>
        <Icon name="plus" size={14} />
      </button>
    </div>
  );
}
