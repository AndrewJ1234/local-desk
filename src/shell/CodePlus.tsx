import { useState } from "react";
import type { IDockviewHeaderActionsProps } from "dockview-react";
import { Icon } from "./Icon";
import { PopMenu } from "./PopMenu";
import { openPane } from "./panes";
import { keyFor } from "./appActions";
import { emit } from "../lib/events";

/** Code tab bar: + right after the last tab, with New File (⌘N) and New Terminal. */
export function CodePlus({ group }: IDockviewHeaderActionsProps) {
  const [at, setAt] = useState<DOMRect | null>(null);
  // openPane adds to the active group: make it this one.
  const here = (run: () => void) => {
    group.api.setActive();
    run();
  };
  return (
    <div className="term-actions">
      <button className="term-action" title="New…" aria-label="New file or terminal" onClick={(e) => setAt(e.currentTarget.getBoundingClientRect())}>
        <Icon name="plus" size={14} />
      </button>
      {at && (
        <PopMenu
          at={at}
          onClose={() => setAt(null)}
          items={[
            { label: "New File", hint: keyFor("new-file"), onSelect: () => here(() => emit("new-file")) },
            { label: "New Terminal", hint: keyFor("new-tab"), onSelect: () => here(() => openPane("code", { kind: "terminal" })) },
          ]}
        />
      )}
    </div>
  );
}
