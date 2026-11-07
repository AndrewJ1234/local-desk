import * as api from "../lib/api";
import { shell } from "../shell/actions";
import { openProjectFolder } from "../shell/actions";
import { openPane } from "../shell/panes";

async function newNote(name: string): Promise<void> {
  try {
    const path = await api.createNote(name);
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

async function changeCaptureShortcut(accel: string): Promise<void> {
  try {
    await api.setCaptureShortcut(accel);
  } catch (e) {
    window.alert(String(e));
  }
}

/** A second palette step that asks for one line of text (WKWebView has no window.prompt). */
export interface CommandInput {
  placeholder: string;
  /** Pre-fills the field. */
  initial?: () => Promise<string>;
  /** Called with the trimmed, non-empty value. */
  submit: (value: string) => Promise<void>;
}

export type Command = { id: string; label: string } & (
  | { run: () => void | Promise<void>; input?: undefined }
  | { input: CommandInput; run?: undefined }
);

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
  {
    id: "new-note",
    label: "New note…",
    input: { placeholder: "New note name", submit: newNote },
  },
  { id: "go-to-file", label: "Go to file…", run: () => shell.openFilePalette() },
  { id: "search-notes", label: "Search notes…", run: () => shell.searchNotes() },
  {
    id: "open-thought-map",
    label: "Open thought map",
    run: () => {
      const ws = shell.activeWorkspace();
      const target = ws === "code" || ws === "notes" ? ws : "notes";
      shell.switchWorkspace(target);
      openPane(target, { kind: "graph" });
    },
  },
  { id: "toggle-sidebar", label: "Toggle sidebar", run: () => shell.toggleSidebar() },
  { id: "open-today", label: "Open Today", run: () => shell.switchWorkspace("today") },
  {
    id: "capture-shortcut",
    label: "Change capture shortcut…",
    input: {
      placeholder: "Global capture shortcut, e.g. CmdOrCtrl+Shift+N",
      initial: async () => (await api.getSettings()).capture_shortcut,
      submit: changeCaptureShortcut,
    },
  },
];
