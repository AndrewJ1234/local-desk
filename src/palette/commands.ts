import * as api from "../lib/api";
import { shell } from "../shell/actions";
import { openProjectFolder } from "../shell/actions";
import { openPane } from "../shell/panes";
import { settingsWorkspace } from "../shell/appActionHandlers";
import { resolveLink } from "../notes/links";
import { downloadModel, startDictation } from "../dictation/Dictation";
import { emit } from "../lib/events";
import { browserStore } from "../browser/store";
import { setTheme } from "../theme/theme";
import { THEMES } from "../theme/themes";
import { signInToGitHub } from "../github/signIn";
import { openWelcomePane } from "../onboarding/welcome";
import { startTour } from "../onboarding/tour";
import { checkFromPalette } from "../settings/updates";
import { openReview } from "../review/open";
import { openAboutMe } from "../aboutMe/open";

async function newNote(name: string): Promise<void> {
  try {
    const path = await api.createNote(name);
    shell.switchWorkspace("notes");
    openPane("notes", { kind: "editor", path });
  } catch (e) {
    window.alert(api.errorText(e));
  }
}

/** The active workspace if it has panes, else Notes (switching to it). */
function paneWorkspace(): "code" | "notes" {
  const ws = shell.activeWorkspace();
  const target = ws === "code" || ws === "notes" ? ws : "notes";
  shell.switchWorkspace(target);
  return target;
}

async function openNoteBeside(name: string): Promise<void> {
  const note = resolveLink(name, await api.listNotes());
  if (!note) return window.alert(`No note named "${name}".`);
  openPane(paneWorkspace(), { kind: "editor", path: note.path }, "right");
}

async function openFolder(): Promise<void> {
  try {
    await openProjectFolder();
  } catch (e) {
    window.alert(api.errorText(e));
  }
}

async function changeAiCommand(command: string): Promise<void> {
  try {
    await api.setAiCommand(command);
    emit("settings-changed");
  } catch (e) {
    window.alert(api.errorText(e));
  }
}

async function changeDictationShortcut(accel: string): Promise<void> {
  try {
    await api.setDictationShortcut(accel);
    emit("settings-changed");
  } catch (e) {
    window.alert(api.errorText(e));
  }
}

async function setNudge(enabled: boolean, time?: string): Promise<void> {
  try {
    const s = await api.getSettings();
    await api.setNudge(enabled, time ?? s.nudge_time);
    emit("settings-changed");
    window.alert(enabled ? `Journal nudge on, daily at ${time ?? s.nudge_time}.` : "Journal nudge off.");
  } catch (e) {
    window.alert(api.errorText(e));
  }
}

async function screenTime(fn: () => Promise<void>, done: string): Promise<void> {
  try {
    await fn();
    emit("habits-changed");
    window.alert(done);
  } catch (e) {
    window.alert(api.errorText(e));
  }
}

async function deleteModel(): Promise<void> {
  try {
    await api.modelDelete();
    window.alert("Dictation model deleted.");
  } catch (e) {
    window.alert(api.errorText(e));
  }
}

async function changeCaptureShortcut(accel: string): Promise<void> {
  try {
    await api.setCaptureShortcut(accel);
    emit("settings-changed");
  } catch (e) {
    window.alert(api.errorText(e));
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
    id: "settings-open",
    label: "Settings: Open",
    run: () => {
      const ws = settingsWorkspace(shell.activeWorkspace());
      shell.switchWorkspace(ws);
      openPane(ws, { kind: "settings" });
    },
  },
  {
    id: "help-welcome",
    label: "Help: Open Welcome",
    run: openWelcomePane,
  },
  { id: "help-tour", label: "Help: Start Tour", run: startTour },
  { id: "review-week", label: "Review: This week", run: openReview },
  { id: "about-me-open", label: "About me: Open", run: openAboutMe },
  { id: "check-updates", label: "Check for Updates", run: () => checkFromPalette() },
  {
    id: "new-terminal",
    label: "New terminal",
    run: () => {
      shell.switchWorkspace("code");
      openPane("code", { kind: "terminal" });
    },
  },
  {
    id: "github-sign-in",
    label: "Sign in to GitHub",
    run: signInToGitHub,
  },
  { id: "split-right", label: "New terminal to the right", run: () => shell.split("right") },
  { id: "split-down", label: "New terminal below", run: () => shell.split("below") },
  {
    id: "map-right",
    label: "Open thought map to the right",
    run: () => openPane(paneWorkspace(), { kind: "graph" }, "right"),
  },
  {
    id: "note-right",
    label: "Open note to the right…",
    input: { placeholder: "Note name", submit: (name) => openNoteBeside(name) },
  },
  { id: "open-folder", label: "Open Project…", run: openFolder },
  {
    id: "new-note",
    label: "New note…",
    input: { placeholder: "New note name", submit: newNote },
  },
  { id: "search-notes", label: "Search notes…", run: () => shell.searchNotes() },
  { id: "search-code", label: "Search code…", run: () => shell.searchCode() },
  { id: "open-thought-map", label: "Open thought map", run: () => openPane(paneWorkspace(), { kind: "graph" }) },
  {
    id: "notes-home",
    label: "Notes: Home",
    run: () => {
      shell.switchWorkspace("notes");
      openPane("notes", { kind: "home" });
    },
  },
  {
    id: "notes-table",
    label: "Notes: Table",
    run: () => {
      shell.switchWorkspace("notes");
      openPane("notes", { kind: "table" });
    },
  },
  { id: "notes-send-task", label: "Notes: Send Task to Reminders", run: () => emit("send-task-to-reminders") },
  { id: "note-history", label: "Note: Show history", run: () => emit("note-history") },
  { id: "notes-share", label: "Notes: Share Note…", run: () => emit("share-note") },
  {
    id: "new-private-tab",
    label: "New private tab",
    run: () => {
      shell.switchWorkspace("browser");
      // Wait one frame so the Browser is on screen before it places its webview.
      requestAnimationFrame(() => browserStore.newPrivate());
    },
  },
  {
    id: "calendar-quick-add",
    label: "Calendar: Quick Add",
    run: () => {
      shell.switchWorkspace("today");
      // Today may not be mounted yet: retry for a few frames.
      let tries = 10;
      const focus = () => {
        const el = document.getElementById("calendar-quick-add");
        if (el) el.focus();
        else if (--tries > 0) requestAnimationFrame(focus);
      };
      requestAnimationFrame(focus);
    },
  },
  {
    id: "open-todays-page",
    label: "Open today's page",
    run: async () => {
      const path = await api.todayPath();
      shell.switchWorkspace("notes");
      openPane("notes", { kind: "editor", path });
    },
  },
  {
    id: "capture-shortcut",
    label: "Change capture shortcut…",
    input: {
      placeholder: "Global capture shortcut, e.g. CmdOrCtrl+Shift+N",
      initial: async () => (await api.getSettings()).capture_shortcut,
      submit: changeCaptureShortcut,
    },
  },
  {
    id: "ai-command",
    label: "Change AI terminal command…",
    input: {
      placeholder: "Typed into the sparkle terminal, e.g. claude or codex --model o3",
      initial: async () => (await api.getSettings()).ai_command,
      submit: changeAiCommand,
    },
  },
  { id: "start-dictation", label: "Start dictation", run: () => startDictation({ fromPalette: true }) },
  { id: "download-model", label: "Download dictation model…", run: downloadModel },
  { id: "delete-model", label: "Delete dictation model", run: deleteModel },
  {
    id: "dictation-shortcut",
    label: "Change dictation shortcut…",
    input: {
      placeholder: "Dictation shortcut inside big-app, e.g. RightAlt (double-tap right ⌥) or Alt+Space",
      initial: async () => (await api.getSettings()).dictation_shortcut,
      submit: changeDictationShortcut,
    },
  },
  {
    id: "nudge-time",
    label: "Set journal nudge time…",
    input: {
      placeholder: "Daily journal nudge, 24-hour HH:MM, e.g. 21:00",
      initial: async () => (await api.getSettings()).nudge_time,
      submit: (t) => setNudge(true, t),
    },
  },
  { id: "nudge-off", label: "Turn journal nudge off", run: () => setNudge(false) },
  { id: "nudge-on", label: "Turn journal nudge on", run: () => setNudge(true) },
  ...THEMES.map((t) => ({ id: `theme-${t.id}`, label: `Theme: ${t.name}`, run: () => setTheme(t.id) })),
  {
    id: "new-habit",
    label: "New habit…",
    run: () => {
      shell.switchWorkspace("habits");
      emit("habit-new");
    },
  },
  {
    id: "money-log",
    label: "Log a purchase",
    run: () => {
      shell.switchWorkspace("finance");
      emit("money-log");
    },
  },
  { id: "screen-pause", label: "Pause screen time", run: () => screenTime(() => api.screenPause(true), "Screen time paused.") },
  { id: "screen-resume", label: "Resume screen time", run: () => screenTime(() => api.screenPause(false), "Screen time on.") },
  {
    id: "screen-delete-day",
    label: "Delete screen time for a day…",
    input: {
      placeholder: "Day to delete, YYYY-MM-DD",
      submit: (day) => screenTime(() => api.screenDeleteDay(day), `Screen time for ${day} deleted.`),
    },
  },
  {
    id: "screen-blocklist",
    label: "Edit screen-time block list…",
    input: {
      placeholder: "Sites never recorded, comma separated",
      initial: async () => (await api.blocklistGet()).join(", "),
      submit: (list) =>
        screenTime(
          () => api.blocklistSet(list.split(",").map((d) => d.trim()).filter(Boolean)),
          "Block list saved.",
        ),
    },
  },
];
