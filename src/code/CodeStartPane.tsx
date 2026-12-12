// Code with no tab open: what to do next, beside the file tree (VS Code / Zed style).
// Shown by dockview as the empty dock's watermark; the terminal is one keypress away.
import { shell } from "../shell/actions";
import { Icon } from "../shell/Icon";

export function CodeStartPane() {
  return (
    <div className="newtab">
      <div className="newtab-list">
        <button className="newtab-row" onClick={() => shell.openFilePalette()}>
          <Icon name="doc" />
          <span>Go to file</span>
          <kbd>⌘P</kbd>
        </button>
        <button className="newtab-row" onClick={() => shell.searchCode()}>
          <Icon name="search" />
          <span>Search in project</span>
          <kbd>⌘⇧F</kbd>
        </button>
        <button className="newtab-row" onClick={() => shell.toggleTerminal()}>
          <Icon name="terminal" />
          <span>Open terminal</span>
          <kbd>⌃`</kbd>
        </button>
        <button className="newtab-row" onClick={() => void shell.openProject()}>
          <Icon name="folder" />
          <span>Open folder…</span>
        </button>
      </div>
    </div>
  );
}
