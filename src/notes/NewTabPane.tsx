// ⌘T in Notes: an empty tab that offers what to open next. The note opened takes this tab's
// place (openPane in panes.ts), as in Obsidian.
import { useEffect, useState } from "react";
import * as api from "../lib/api";
import { on } from "../lib/events";
import { newNoteName } from "../lib/notesView";
import { shell } from "../shell/actions";
import { Icon } from "../shell/Icon";
import { openPane } from "../shell/panes";
import { sceneFor } from "../theme/scenes";
import { loadScene, loadTheme } from "../theme/theme";

const currentScene = () => sceneFor(loadTheme(), loadScene() !== "off");

export function NewTabPane() {
  // The name field for "New note": null while closed.
  const [naming, setNaming] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [scene, setScene] = useState(currentScene);
  useEffect(() => on("theme-changed", () => setScene(currentScene())), []);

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
      {scene && <img className="newtab-scene" src={scene} alt="" aria-hidden />}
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
