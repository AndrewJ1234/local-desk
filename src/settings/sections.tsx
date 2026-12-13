// Settings building blocks (a titled hairline card of rows) and the sections that do not need
// the Rust-side settings: Projects, Editor and the macOS permission shortcuts.
import { useEffect, useState } from "react";
import * as api from "../lib/api";
import { on } from "../lib/events";
import { shell } from "../shell/actions";
import { Icon } from "../shell/Icon";
import { projectName } from "../code/projects";
import { WORKSPACES } from "../workspaces";
import { FONT_SIZES, loadPrefs, setPrefs, type Prefs } from "./prefs";

export function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="settings-group">
      <div className="settings-group-title">{title}</div>
      <div className="settings-card">{children}</div>
    </section>
  );
}

/** Name and a one-line hint on the left, the control on the right; `below` adds lines (errors, notes) under it. */
export function Row({ label, hint, children, below }: { label: React.ReactNode; hint?: string; children?: React.ReactNode; below?: React.ReactNode }) {
  return (
    <div className="settings-row">
      <span className="settings-text">
        <span className="settings-label">{label}</span>
        {hint && <span className="settings-hint">{hint}</span>}
      </span>
      <span className="settings-control">{children}</span>
      {below && <div className="settings-below">{below}</div>}
    </div>
  );
}

export function ProjectsSection() {
  const [, bump] = useState(0);
  useEffect(() => {
    const offs = (["project-changed", "project-color-changed"] as const).map((e) => on(e, () => bump((n) => n + 1)));
    return () => offs.forEach((off) => off());
  }, []);
  const { list, active } = shell.projects();
  return (
    <Group title="Projects">
      {list.map((p) => (
        <Row key={p.path} label={<>{projectName(p.path)}{p.path === active && <span className="settings-badge">Open</span>}</>} hint={p.path}>
          <button className="settings-x" aria-label={`Remove ${projectName(p.path)}`} title="Remove from list (files stay)"
            onClick={() => void shell.closeProject(p.path)}>×</button>
        </Row>
      ))}
      <div className="settings-row">
        <button className="settings-add" onClick={() => void shell.openProject()}>
          <Icon name="folder" />Add folder…
        </button>
      </div>
    </Group>
  );
}

export function EditorSection() {
  const [p, setP] = useState(loadPrefs);
  useEffect(() => on("prefs-changed", () => setP(loadPrefs())), []);
  const set = (patch: Partial<Prefs>) => setPrefs(patch);
  const sizes = (key: "codeFont" | "noteFont") => (
    <select className="settings-select" value={p[key]} aria-label={key === "codeFont" ? "Code font size" : "Note font size"}
      onChange={(e) => set({ [key]: Number(e.target.value) })}>
      {FONT_SIZES.map((n) => <option key={n} value={n}>{n} px</option>)}
    </select>
  );
  return (
    <>
      <Group title="Text">
        <Row label="Code font size" hint="Code editor and terminal">{sizes("codeFont")}</Row>
        <Row label="Note font size" hint="Notes and the journal">{sizes("noteFont")}</Row>
      </Group>
      <Group title="Code">
        <Row label="Tab width" hint="Spaces per indent level">
          <select className="settings-select" value={p.tabWidth} aria-label="Tab width"
            onChange={(e) => set({ tabWidth: Number(e.target.value) as Prefs["tabWidth"] })}>
            {[2, 4, 8].map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </Row>
        <Row label="Wrap long lines" hint="Notes always wrap">
          <input type="checkbox" className="settings-switch" checked={p.wrap} aria-label="Wrap long lines"
            onChange={() => set({ wrap: !p.wrap })} />
        </Row>
      </Group>
    </>
  );
}

/** Open on start: the last workspace, or always the same one. */
export function OpenOnRow() {
  const [openOn, setOpenOn] = useState(() => loadPrefs().openOn);
  return (
    <Row label="Open on start" hint="Workspace shown when the app opens">
      <select className="settings-select" value={openOn} aria-label="Open on start"
        onChange={(e) => { const v = e.target.value as Prefs["openOn"]; setOpenOn(v); setPrefs({ openOn: v }); }}>
        <option value="last">Last used</option>
        {WORKSPACES.map((w) => <option key={w.id} value={w.id}>{w.label}</option>)}
      </select>
    </Row>
  );
}

export function NewTabRow() {
  const [newTab, setNewTab] = useState(() => loadPrefs().newTab);
  return (
    <Row label="New tab page" hint="What an empty tab shows">
      <select className="settings-select" value={newTab} aria-label="New tab page"
        onChange={(e) => { const v = e.target.value as Prefs["newTab"]; setNewTab(v); setPrefs({ newTab: v }); }}>
        <option value="minimal">Minimal</option>
        <option value="glance">Glance</option>
      </select>
    </Row>
  );
}

/** macOS decides these; big-app can only point at the right System Settings page. */
export function AccessRows() {
  return (
    <>
      <Row label="Microphone" hint="For dictation and the voice journal">
        <button className="browser-pill" onClick={() => void api.micOpenSettings().catch(() => {})}>Open System Settings</button>
      </Row>
      <Row label="Calendar & Reminders" hint="Events and tasks on Today">
        <button className="browser-pill" onClick={() => void api.calendarOpenSettings().catch(() => {})}>Open System Settings</button>
      </Row>
    </>
  );
}

/** The Mac's Reminders lists, and a field to add one (it lands in the default list's account). */
export function ReminderListsRow() {
  const [lists, setLists] = useState<api.CalSource[] | null>(null);
  const [name, setName] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const load = () =>
    api.calendarSources()
      .then((s) => setLists(s.filter((c) => c.kind === "reminder")))
      .catch(() => setLists(null));
  useEffect(() => void load(), []);
  if (!lists) return null; // access is off; the row above opens System Settings
  const create = async () => {
    try {
      await api.reminderListCreate(name);
      setName("");
      setErr(null);
      await load();
    } catch (e) {
      setErr(String(e));
    }
  };
  return (
    <Row
      label="Reminder lists"
      hint={lists.map((l) => l.title).join(", ") || "None yet"}
      below={err && <div className="settings-error">{err}</div>}
    >
      <input
        className="note-filter settings-input settings-input-short"
        value={name}
        placeholder="New list"
        aria-label="New reminder list"
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && name.trim()) void create();
          else if (e.key === "Escape") setName("");
        }}
      />
    </Row>
  );
}
