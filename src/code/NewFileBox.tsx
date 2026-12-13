import { useEffect, useRef, useState } from "react";
import * as api from "../lib/api";
import { on } from "../lib/events";
import { openPane } from "../shell/panes";
import { shell } from "../shell/actions";
import { projectName } from "./projects";

/** ⌘N in Code (and the tab bar's +): a name box like Cursor's. Creates the file in the open
 *  project (folders in the name are made too) and opens it. */
export function NewFileBox() {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const busy = useRef(false); // Enter held down must not send a second create

  useEffect(() => on("new-file", () => setOpen(true)), []);
  if (!open) return null;

  const close = () => {
    setOpen(false);
    setName("");
    setError("");
  };
  const project = shell.projects().active;
  const create = async () => {
    const rel = name.trim();
    if (!rel) return close();
    // Rust writes into its own project folder; with no project open here, it may be a closed one.
    if (!project) return setError("Open a project first.");
    if (busy.current) return;
    busy.current = true;
    try {
      const path = await api.createProjectFile(rel);
      close();
      // ⌘1… still work while the box is up: show Code so the new tab is seen.
      shell.switchWorkspace("code");
      openPane("code", { kind: "editor", path });
    } catch (e) {
      setError(api.errorText(e));
    } finally {
      busy.current = false;
    }
  };

  return (
    <div className="palette-backdrop" onClick={close}>
      <div className="palette" onClick={(e) => e.stopPropagation()}>
        <input
          className="newfile-input"
          autoFocus
          aria-label="New file name"
          placeholder={`New file in ${project ? projectName(project) : "project"}, e.g. src/util.ts`}
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            setError("");
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") void create();
            else if (e.key === "Escape") close();
          }}
        />
        <div className={error ? "newfile-msg error" : "newfile-msg"}>{error || "Enter to create · Esc to cancel"}</div>
      </div>
    </div>
  );
}
