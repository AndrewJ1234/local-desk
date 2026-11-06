import * as api from "../lib/api";
import { shell } from "../shell/actions";
import { openProjectFolder } from "../shell/actions";
import { openPane } from "../shell/panes";

async function newNote(): Promise<void> {
  const name = window.prompt("New note name");
  if (!name?.trim()) return;
  try {
    const path = await api.createNote(name.trim());
    shell.switchWorkspace("notes");
    openPane("notes", { kind: "editor", path });
  } catch (e) {
    window.alert(String(e));
  }
}

async function openFolder(): Promise<void> {
  try {
    await openProjectFolder();
  } catch (e) {
    window.alert(String(e));
  }
}

async function changeCaptureShortcut(): Promise<void> {
  const accel = window.prompt("Global capture shortcut", "CmdOrCtrl+Shift+N");
  if (!accel?.trim()) return;
  try {
    await api.setCaptureShortcut(accel.trim());
  } catch (e) {
    window.alert(String(e));
  }
}

export interface Command {
  id: string;
  label: string;
  run: () => void | Promise<void>;
}

export const COMMANDS: Command[] = [
  {
    id: "new-terminal",
    label: "New terminal",
    run: () => {
      shell.switchWorkspace("code");
      openPane("code", { kind: "terminal" });
    },
  },
  { id: "split-right", label: "Split right", run: () => shell.split("right") },
  { id: "split-down", label: "Split down", run: () => shell.split("below") },
  ...(
    [
      ["today", "Today"],
      ["code", "Code"],
      ["notes", "Notes"],
      ["journal", "Journal"],
      ["finance", "Finance"],
    ] as const
  ).map(([id, label]) => ({
    id: `switch-${id}`,
    label: `Switch to ${label}`,
    run: () => shell.switchWorkspace(id),
  })),
  { id: "open-folder", label: "Open folder…", run: openFolder },
  { id: "new-note", label: "New note…", run: newNote },
  { id: "toggle-sidebar", label: "Toggle sidebar", run: () => shell.toggleSidebar() },
  { id: "open-today", label: "Open Today", run: () => shell.switchWorkspace("today") },
  { id: "capture-shortcut", label: "Change capture shortcut…", run: changeCaptureShortcut },
];
