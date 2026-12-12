// ⌘T in Notes: an empty tab that offers what to open next. The note opened takes this tab's
// place (openPane in panes.ts), as in Obsidian.
import { useState } from "react";
import * as api from "../lib/api";
import { newNoteName } from "../lib/notesView";
import { shell } from "../shell/actions";
import { Icon } from "../shell/Icon";
import { openPane } from "../shell/panes";
import { SceneBackdrop } from "../theme/SceneBackdrop";

export function NewTabPane() {
  // The name field for "New note": null while closed.
  const [naming, setNaming] = useState<string | null>(null);
  const [error, setError] = useState("");

  const create = async () => {
    const name = newNoteName(naming ?? "");
    if (!name) return setNaming(null);
    try {
      openPane("notes", { kind: "editor", path: await api.createNote(name) });
    } catch (e) {
      setError(api.errorText(e));
    }
  };

  return (
    <div className="newtab">
      <SceneBackdrop />
      <div className="newtab-list">
        {naming === null ? (
          <button className="newtab-row" onClick={() => setNaming("")}>
            <Icon name="compose" />
            <span>New note</span>
          </button>
        ) : (
          <input
            className="note-filter newtab-name"
            aria-label="New note name"
            placeholder="New note name"
            autoFocus
            value={naming}
            onChange={(e) => {
              setNaming(e.target.value);
              setError("");
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") void create();
              if (e.key === "Escape") setNaming(null);
            }}
          />
        )}
        {error && <div className="newtab-error">{error}</div>}
        <button className="newtab-row" onClick={() => shell.openFilePalette()}>
          <Icon name="doc" />
          <span>Go to file</span>
          <kbd>⌘P</kbd>
        </button>
        <button className="newtab-row" onClick={() => shell.searchNotes()}>
          <Icon name="search" />
          <span>Search notes</span>
          <kbd>⌘⇧F</kbd>
        </button>
      </div>
    </div>
  );
}
