import * as api from "../lib/api";
import { shell } from "../shell/actions";
import { openPane } from "../shell/panes";

/** Opens a search result the same way the Code and Notes sidebars open theirs. */
export async function openHit(hit: api.FileHit): Promise<void> {
  if (hit.root === "project") {
    await api.readText(hit.path); // binary / non-UTF-8 / too big: throws, no tab opens
    shell.switchWorkspace("code");
    openPane("code", { kind: "editor", path: hit.path });
  } else {
    shell.switchWorkspace("notes");
    openPane("notes", { kind: "editor", path: hit.path });
  }
}
