import * as api from "../lib/api";
import { shell } from "../shell/actions";
import { openPane } from "../shell/panes";
import { attachmentLinkOf } from "../notes/attachments";

/** Opens a search result the same way the Code and Notes sidebars open theirs. */
export async function openHit(hit: api.FileHit, line?: number): Promise<void> {
  // An attachment opens in its macOS app (or Finder), not as a text tab.
  const att = attachmentLinkOf(hit);
  if (att) return api.openAttachment(att.note, att.link);
  // Binary / non-UTF-8 / too big: throws, no tab opens. Notes folders can hold attachments too.
  // The guard allows the active project only: a file of another open project switches to it first.
  if (hit.root === "project" && hit.base !== shell.projects().active) {
    await shell.switchProject(hit.base);
    if (shell.projects().active !== hit.base) throw new Error("That project folder cannot be opened.");
  }
  await api.readText(hit.path);
  const ws = hit.root === "project" ? "code" : "notes";
  shell.switchWorkspace(ws);
  openPane(ws, line ? { kind: "editor", path: hit.path, line } : { kind: "editor", path: hit.path });
}
