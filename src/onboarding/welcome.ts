import * as api from "../lib/api";
import { keyFor, keyLabel } from "../shell/appActions";
import { shell } from "../shell/actions";
import { openPane } from "../shell/panes";

export function welcomeText(dictationKey: string): string {
  return `# Welcome

big-app keeps your browser, notes, code, habits and money in one place.

## Workspaces

- Browser: browse the web.
- Today: your day at a glance.
- Code: projects and terminals.
- Notes: this note lives here. Write anything.
- Habits: track what you do daily.
- Finance: spending and holdings, by voice.

## Shortcuts

- Command palette: ${keyFor("palette")}
- Go to file: ${keyFor("go-to-file")}
- Switch workspace: ${keyFor("ws-1")}–${keyFor("ws-6")}
- Toggle sidebar: ${keyFor("sidebar")}
- Settings: ${keyFor("settings")}
- Toggle terminal: ${keyFor("toggle-terminal")}
- Dictate: ${dictationKey}

## Your data

Your data lives in \`~/big-app-data\` on this Mac. Nothing personal leaves the Mac. AI that reads your notes runs on-device.

Replay the tour: ${keyFor("palette")} → Help: Start Tour.
`;
}

// Returns the Welcome note's path, writing it if missing or empty. Never overwrites user content.
export async function openWelcome(): Promise<string> {
  const text = welcomeText(keyLabel((await api.getSettings()).dictation_shortcut || "Alt+Space"));
  let path: string;
  try {
    path = await api.createNote("Welcome");
  } catch (err) {
    if (!String(err).includes("already exists")) throw err;
    const found = (await api.listNotes()).find((n) => n.rel === "Welcome.md");
    if (!found) throw err;
    if ((await api.readText(found.path)).trim() !== "") return found.path;
    path = found.path;
  }
  await api.writeText(path, text);
  return path;
}

export async function openWelcomePane(): Promise<void> {
  const path = await openWelcome();
  shell.switchWorkspace("notes");
  openPane("notes", { kind: "editor", path });
}
