import * as api from "../lib/api";
import { shell } from "../shell/actions";
import { openPane } from "../shell/panes";

/** Opens a search result the same way the Code and Notes sidebars open theirs. */
export async function openHit(hit: api.FileHit): Promise<void> {
  // Binary / non-UTF-8 / too big: throws, no tab opens. Notes folders can hold attachments too.
  await api.readText(hit.path);
  const ws = hit.root === "project" ? "code" : "notes";
  shell.switchWorkspace(ws);
  openPane(ws, { kind: "editor", path: hit.path });
}
