import { useEffect, useState } from "react";
import * as api from "../lib/api";
import { openAboutMe } from "../aboutMe/open";
import type { Settings } from "../lib/api";
import { emit, on } from "../lib/events";
import { shell } from "../shell/actions";
import { saveField, saveNudgeTime, SECTIONS, type SectionId } from "./field";
import { ThemeSection } from "./ThemeSection";
import { runCheck, runInstall, updateText, type UpdateState } from "./updates";
import { getVersion } from "@tauri-apps/api/app";
import { AccessRows, EditorSection, Group, NewTabRow, OpenOnRow, ProjectsSection, ReminderListsRow, Row } from "./sections";

export function SettingsPane() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [section, setSection] = useState<SectionId>("general");
  const [error, setError] = useState<string | null>(null);
  const [ai, setAi] = useState("");
  const [aiErr, setAiErr] = useState<string | null>(null);
  const [capture, setCapture] = useState("");
  const [captureErr, setCaptureErr] = useState<string | null>(null);
  const [dictation, setDictation] = useState("");
  const [dictationErr, setDictationErr] = useState<string | null>(null);
  const [nudgeTime, setNudgeTime] = useState("21:00");
  const [nudgeErr, setNudgeErr] = useState<string | null>(null);
  const [launchErr, setLaunchErr] = useState<string | null>(null);
  const [screenErr, setScreenErr] = useState<string | null>(null);
  const [update, setUpdate] = useState<UpdateState>({ kind: "idle" });
  const [version, setVersion] = useState("");

  const load = () => {
    void api
      .getSettings()
      .then((s) => {
        setSettings(s);
        setAi(s.ai_command);
        setCapture(s.capture_shortcut);
        setDictation(s.dictation_shortcut);
        setNudgeTime(s.nudge_time);
        setError(null);
        setAiErr(null);
        setCaptureErr(null);
        setDictationErr(null);
        setNudgeErr(null);
        setLaunchErr(null);
        setScreenErr(null);
      })
      .catch((e) => setError(api.errorText(e)));
  };

  useEffect(() => {
    load();
    void getVersion().then(setVersion).catch(() => {});
    const offs = (["settings-changed", "habits-changed", "project-changed"] as const).map((e) => on(e, load));
    return () => offs.forEach((off) => off());
  }, []);

  const save = async <K extends keyof Settings>(key: K, next: Settings[K], run: (v: Settings[K]) => Promise<unknown>) => {
    if (!settings) return null;
    const err = await saveField(next, settings[key], (v) => run(v));
    if (err === null) setSettings({ ...settings, [key]: next });
    return err;
  };

  const toggleLaunch = async () => {
    if (!settings) return;
    const err = await save("launch_at_login", !settings.launch_at_login, (v) => api.setLaunchAtLogin(v));
    setLaunchErr(err);
  };

  const saveAi = async () => {
    if (!settings) return;
    const err = await save("ai_command", ai, (v) => api.setAiCommand(v));
    setAiErr(err);
  };

  const saveCapture = async () => {
    if (!settings) return;
    const err = await save("capture_shortcut", capture, async (v) => { await api.setCaptureShortcut(v); emit("settings-changed"); });
    setCaptureErr(err);
  };

  const saveDictation = async () => {
    if (!settings) return;
    const err = await save("dictation_shortcut", dictation, async (v) => { await api.setDictationShortcut(v); emit("settings-changed"); });
    setDictationErr(err);
  };

  const toggleNudge = async () => {
    if (!settings) return;
    const next = !settings.nudge_enabled;
    const err = await save("nudge_enabled", next, async (v) => { await api.setNudge(v, settings.nudge_time); emit("settings-changed"); });
    setNudgeErr(err);
  };

  const saveNudge = async () => {
    if (!settings) return;
    const err = await saveNudgeTime(nudgeTime, settings, async (enabled, t) => { await api.setNudge(enabled, t); emit("settings-changed"); });
    if (err === null) setSettings({ ...settings, nudge_time: nudgeTime });
    setNudgeErr(err);
  };

  const toggleScreen = async () => {
    if (!settings) return;
    const next = !settings.screen_time_paused;
    const err = await save("screen_time_paused", next, async (v) => { await api.screenPause(v); emit("habits-changed"); });
    setScreenErr(err);
  };

  const openWeather = () => {
    shell.switchWorkspace("today");
    // let Today mount, then open the sheet
    setTimeout(() => emit("weather-edit"), 0);
  };

  return (
    <div className="settings-pane">
      <div className="settings-sidebar">
        <div className="settings-heading">Settings</div>
        {SECTIONS.map((s) => (
          <button
            key={s.id}
            className={"settings-section" + (section === s.id ? " is-active" : "")}
            onClick={() => setSection(s.id)}
          >
            {s.label}
          </button>
        ))}
      </div>
      <div className="settings-body">
        {error && <div className="settings-error">{error}</div>}
        {!settings ? (
          <div className="settings-empty">Loading…</div>
        ) : section === "general" ? (
          <>
            <Group title="App">
              <Row label={`Version ${version}`} hint={updateText(update)}
                below={update.kind === "available" && (
                  <>
                    {update.info.notes && <div className="settings-notes">{update.info.notes}</div>}
                    <span className="settings-control-row">
                      <button className="browser-pill" onClick={() => void runInstall(setUpdate)}>Install and restart</button>
                      <button className="browser-pill" onClick={() => setUpdate({ kind: "idle" })}>Not now</button>
                    </span>
                  </>
                )}>
                <button className="browser-pill" disabled={update.kind === "checking" || update.kind === "installing"}
                  onClick={() => void runCheck(update, setUpdate)}>Check for updates</button>
              </Row>
              <Row label="Launch at login" hint="Starts big-app when you log in" below={launchErr && <div className="settings-error">{launchErr}</div>}>
                <input type="checkbox" className="settings-switch" checked={settings.launch_at_login} onChange={() => void toggleLaunch()} aria-label="Launch at login" />
              </Row>
              <OpenOnRow />
            </Group>
            <Group title="Browser">
              <NewTabRow />
            </Group>
            <Group title="AI">
              <Row label="AI command" hint="What a new AI terminal runs" below={aiErr && <div className="settings-error">{aiErr}</div>}>
                <input className="note-filter settings-input" value={ai} aria-label="AI command" placeholder="claude"
                  onChange={(e) => { setAi(e.target.value); setAiErr(null); }}
                  onBlur={() => void saveAi()} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} />
              </Row>
              <Row label="About me" hint="A note the weekly review reads, on this Mac only">
                <button className="browser-pill" onClick={() => void openAboutMe()}>Open</button>
              </Row>
            </Group>
          </>
        ) : section === "projects" ? (
          <ProjectsSection />
        ) : section === "editor" ? (
          <EditorSection />
        ) : section === "shortcuts" ? (
          <Group title="Global shortcuts">
            <Row label="Quick capture" hint="Opens the capture window from any app" below={captureErr && <div className="settings-error">{captureErr}</div>}>
              <input className="note-filter settings-input settings-input-short" value={capture} aria-label="Capture shortcut" placeholder="Alt+Space"
                onChange={(e) => { setCapture(e.target.value); setCaptureErr(null); }}
                onBlur={() => void saveCapture()} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} />
            </Row>
            <Row label="Dictation" hint="Hold to talk, release to type" below={dictationErr && <div className="settings-error">{dictationErr}</div>}>
              <input className="note-filter settings-input settings-input-short" value={dictation} aria-label="Dictation shortcut" placeholder="RightAlt"
                onChange={(e) => { setDictation(e.target.value); setDictationErr(null); }}
                onBlur={() => void saveDictation()} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} />
            </Row>
          </Group>
        ) : section === "journal" ? (
          <Group title="Daily nudge">
            <Row label="Remind me to journal" hint="One notification a day">
              <input type="checkbox" className="settings-switch" checked={settings.nudge_enabled} onChange={() => void toggleNudge()} aria-label="Daily nudge" />
            </Row>
            <Row label="Time" hint="24-hour, like 21:00" below={nudgeErr && <div className="settings-error">{nudgeErr}</div>}>
              <input className="note-filter settings-input settings-input-short" value={nudgeTime} aria-label="Nudge time" placeholder="21:00"
                onChange={(e) => { setNudgeTime(e.target.value); setNudgeErr(null); }}
                onBlur={() => void saveNudge()} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} />
            </Row>
          </Group>
        ) : section === "weather" ? (
          <Group title="Weather">
            <Row label="Cities" hint={settings.weather_cities.length > 0 ? settings.weather_cities.map((c) => c.label).join(", ") : "No cities"}>
              <button className="browser-pill" onClick={openWeather}>Edit cities…</button>
            </Row>
          </Group>
        ) : section === "privacy" ? (
          <>
            <Group title="Screen time">
              <Row label="Pause recording" hint="Stops logging sites and projects" below={screenErr && <div className="settings-error">{screenErr}</div>}>
                <input type="checkbox" className="settings-switch" checked={settings.screen_time_paused} onChange={() => void toggleScreen()} aria-label="Pause recording" />
              </Row>
            </Group>
            <Group title="macOS access">
              <AccessRows />
              <ReminderListsRow />
            </Group>
          </>
        ) : section === "theme" ? (
          <ThemeSection />
        ) : null}
      </div>
    </div>
  );
}
