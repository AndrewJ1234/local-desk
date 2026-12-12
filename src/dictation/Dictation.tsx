// Dictation controller + listening bar. Rust records and transcribes; this file decides where the
// text goes (target.ts) and shows what is being heard. Mounted once, in the main window.
import { useEffect, useState, useSyncExternalStore } from "react";
import { EditorView } from "@codemirror/view";
import * as api from "../lib/api";
import { shell } from "../shell/actions";
import { openPane } from "../shell/panes";
import { Icon } from "../shell/Icon";
import { IDLE, ptt, type PttState } from "./ptt";
import { joinText, matchesShortcut, resolveTarget, terminalText, type Target } from "./target";
import { on } from "../lib/events";

export type Bar =
  | { status: "idle"; note: string | null }
  | { status: "starting" }
  | { status: "listening"; startedAt: number; partial: string }
  | { status: "downloading"; pct: number };

let bar: Bar = { status: "idle", note: null };
const current = (): Bar => bar; // read fresh after an await (TS keeps the earlier narrowing)
const subs = new Set<() => void>();
function setBar(b: Bar) {
  bar = b;
  subs.forEach((f) => f());
}

// Where the text goes for the current session.
let target: Target = { kind: "today" };
let view: EditorView | null = null;
let input: HTMLTextAreaElement | HTMLInputElement | null = null;
let termSent = false;
let keys: PttState = IDLE;
let heldCode: string | null = null;
let lastText: Element | null = null; // last focused text place, for starts from the palette

const isTextInput = (el: Element | null): el is HTMLTextAreaElement | HTMLInputElement =>
  el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && el.type === "text");
const qualifies = (el: Element | null) =>
  !!el && !el.closest(".palette") && (!!el.closest(".cm-editor, [data-term-id]") || isTextInput(el));

function snapshot(el: Element | null): void {
  const cm = el?.closest(".cm-editor") as HTMLElement | null;
  view = cm ? EditorView.findFromDOM(cm) : null;
  const term = el?.closest("[data-term-id]") as HTMLElement | null;
  input = isTextInput(el) ? el : null;
  termSent = false;
  target = resolveTarget({
    inEditor: !!cm,
    editorConnected: !!view,
    termId: term ? Number(term.dataset.termId) : null,
    isTextInput: !!input,
  });
}

async function todayField(): Promise<HTMLTextAreaElement | null> {
  shell.switchWorkspace("today");
  for (let i = 0; i < 20; i++) {
    const el = document.querySelector<HTMLTextAreaElement>('textarea[aria-label="Capture a thought"]');
    if (el) return el;
    await new Promise((r) => requestAnimationFrame(r));
  }
  return null;
}

async function insert(text: string): Promise<void> {
  if (!text) return;
  // The place may have closed since the session started: fall back to Today (nothing is lost).
  if (target.kind === "editor" && !view?.dom.isConnected) target = { kind: "today" };
  if (target.kind === "input" && !input?.isConnected) target = { kind: "today" };
  if (target.kind === "today") {
    input = await todayField();
    if (!input) return;
    target = { kind: "input" };
  }
  if (target.kind === "editor" && view) {
    const pos = view.state.selection.main.from;
    const before = view.state.sliceDoc(Math.max(0, pos - 1), pos);
    view.dispatch(view.state.replaceSelection(joinText(before, text)));
  } else if (target.kind === "terminal") {
    void api.termWrite(target.id, (termSent ? " " : "") + terminalText(text));
    termSent = true;
  } else if (target.kind === "input" && input) {
    input.focus();
    const before = input.value.slice(0, input.selectionStart ?? input.value.length);
    // execCommand keeps the field's undo stack and fires React's onChange.
    document.execCommand("insertText", false, joinText(before, text));
  }
}

async function offerDownload(): Promise<void> {
  const { ask } = await import("@tauri-apps/plugin-dialog");
  const yes = await ask("Dictation needs a one-time download of about 470 MB. Download now?", {
    title: "Dictation model",
    okLabel: "Download",
  });
  if (!yes) return setBar({ status: "idle", note: null });
  setBar({ status: "downloading", pct: 0 });
  try {
    await api.modelDownload();
  } catch (e) {
    setBar({ status: "idle", note: String(e) });
  }
}

/** Starts dictation into the focused text place. `fromPalette` uses the last focused one instead. */
export async function startDictation(opts: { fromPalette?: boolean } = {}): Promise<void> {
  if (bar.status !== "idle") return;
  const active = document.activeElement;
  snapshot(opts.fromPalette && !qualifies(active) && lastText?.isConnected ? lastText : active);
  setBar({ status: "starting" });
  try {
    await api.dictationStart();
    // A stop (key release, Esc) may already have ended the session while it was starting.
    if (current().status !== "starting") return;
    if (!keys.active) keys = { active: true, downAt: null };
    setBar({ status: "listening", startedAt: Date.now(), partial: "" });
  } catch (e) {
    keys = IDLE;
    if (String(e) === "no-model") return offerDownload();
    setBar({ status: "idle", note: String(e) });
  }
}

export async function stopDictation(): Promise<void> {
  await api.dictationStop();
}

export async function downloadModel(): Promise<void> {
  if (bar.status === "idle") await offerDownload();
}

/** Nudge clicked: open today's page with the cursor at the end, then dictate into it. */
async function journalNow(): Promise<void> {
  const path = await api.todayPath();
  shell.switchWorkspace("notes");
  openPane("notes", { kind: "editor", path, line: Number.MAX_SAFE_INTEGER });
  for (let i = 0; i < 40; i++) {
    await new Promise((r) => setTimeout(r, 50));
    const cm = document.activeElement?.closest(".cm-editor") as HTMLElement | null;
    const v = cm && EditorView.findFromDOM(cm);
    if (v) {
      v.dispatch({ selection: { anchor: v.state.doc.length }, scrollIntoView: true });
      return startDictation();
    }
  }
}

// "RightAlt": hold or tap right ⌥ on its own. It only counts once it is clearly alone (held
// SOLO_WAIT_MS, or let go with no other key between), so right-⌥ combos still type.
const SOLO = "AltRight";
const SOLO_WAIT_MS = 200;
let solo: { t: number; timer: ReturnType<typeof setTimeout> } | null = null;
let discard = false; // a right-⌥ combo cancelled the session: drop what it heard
const isSolo = (accel: string) => accel.trim().toLowerCase() === "rightalt";

function cancelSolo(): void {
  if (solo) clearTimeout(solo.timer);
  solo = null;
}

function press(t: number, code: string): void {
  const r = ptt(keys, { type: "down", t, repeat: false });
  keys = r.state;
  if (r.action === "start") {
    heldCode = code;
    void startDictation();
  } else if (r.action === "stop") void stopDictation();
}

export function onKeyDown(e: KeyboardEvent, accel: string): void {
  if (e.key === "Escape" && bar.status === "listening") {
    e.preventDefault();
    keys = IDLE;
    void stopDictation();
    return;
  }
  if (isSolo(accel)) {
    if (e.code !== SOLO || e.metaKey || e.ctrlKey || e.shiftKey) {
      // A combo. Held past SOLO_WAIT_MS it already started: cancel that session too.
      cancelSolo();
      if (heldCode === SOLO && keys.downAt !== null) {
        heldCode = null;
        keys = IDLE;
        discard = true;
        void stopDictation();
      }
      return;
    }
    if (e.repeat || solo) return;
    const t = e.timeStamp;
    solo = { t, timer: setTimeout(() => ((solo = null), press(t, SOLO)), SOLO_WAIT_MS) };
    return;
  }
  // Repeats of the held key lose ⌥ once Option is let go first; swallow them or Space scrolls the page.
  const held = e.repeat && e.code === heldCode;
  if (!held && !matchesShortcut(e, accel)) return;
  e.preventDefault();
  e.stopPropagation();
  if (held || e.repeat) return;
  press(e.timeStamp, e.code);
}

export function onKeyUp(e: KeyboardEvent): void {
  if (solo && e.code === SOLO) {
    const t = solo.t;
    cancelSolo();
    press(t, SOLO); // a quick tap, alone: toggles
  }
  // Match the main key only: the modifier is often released first.
  if (e.code !== heldCode) return;
  heldCode = null;
  e.preventDefault();
  e.stopPropagation();
  const r = ptt(keys, { type: "up", t: e.timeStamp });
  keys = r.state;
  if (r.action === "stop") void stopDictation();
}

/** The bar is on screen unless it is idle with nothing to say. */
export function barShown(b: Bar): boolean {
  return !(b.status === "idle" && !b.note);
}

/** For views that must get out of the bar's way (the browser's native page). */
export function useDictationBarShown(): boolean {
  return barShown(useBar());
}

function useBar(): Bar {
  return useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    () => bar,
  );
}

function elapsed(since: number): string {
  const s = Math.floor((Date.now() - since) / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** Status-bar button. `onMouseDown` keeps focus where the text should go. */
export function DictationButton() {
  const b = useBar();
  const on = b.status === "listening";
  return (
    <button
      className={`statusbar-mic${on ? " on" : ""}`}
      aria-label={on ? "Stop dictation" : "Start dictation"}
      title={on ? "Stop dictation" : "Start dictation (hold right ⌥)"}
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => void (on ? stopDictation() : startDictation())}
    >
      <Icon name="mic" size={14} />
    </button>
  );
}

export function DictationBar() {
  const b = useBar();
  const [, tick] = useState(0);
  const [accel, setAccel] = useState("RightAlt");

  useEffect(() => {
    const load = () => void api.getSettings().then((s) => setAccel(s.dictation_shortcut));
    load();
    return on("settings-changed", load);
  }, []);

  useEffect(() => {
    const down = (e: KeyboardEvent) => onKeyDown(e, accel);
    const focus = (e: FocusEvent) => {
      if (qualifies(e.target as Element)) lastText = e.target as Element;
    };
    window.addEventListener("keydown", down, true);
    window.addEventListener("keyup", onKeyUp, true);
    window.addEventListener("focusin", focus);
    return () => {
      window.removeEventListener("keydown", down, true);
      window.removeEventListener("keyup", onKeyUp, true);
      window.removeEventListener("focusin", focus);
    };
  }, [accel]);

  useEffect(() => {
    const offs = [
      api.onDictationFinal((t) => discard || void insert(t)),
      api.onDictationPartial((t) => bar.status === "listening" && setBar({ ...bar, partial: t })),
      api.onDictationStopped((s) => {
        keys = IDLE;
        heldCode = null;
        discard = false;
        const note =
          s.reason === "error" ? s.message : s.reason === "silence" ? "Stopped after a minute of silence." : null;
        setBar({ status: "idle", note });
      }),
      api.onNudgeOpen(() => void journalNow()),
      api.onModelProgress((done, total) => setBar({ status: "downloading", pct: Math.floor((done / total) * 100) })),
      api.onModelDone((ok, error) =>
        setBar({ status: "idle", note: ok ? "Dictation model ready. Hold right ⌥ to talk." : error }),
      ),
    ];
    return () => offs.forEach((p) => void p.then((off) => off()));
  }, []);

  useEffect(() => {
    if (b.status !== "listening") return;
    const t = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [b.status]);

  useEffect(() => {
    if (b.status !== "idle" || !b.note) return;
    const t = setTimeout(() => setBar({ status: "idle", note: null }), 6000);
    return () => clearTimeout(t);
  }, [b]);

  if (!barShown(b)) return null;
  return (
    <div className="dictation-bar" role="status">
      {b.status === "idle" && <span className="dictation-note">{b.note}</span>}
      {b.status === "starting" && <span className="dictation-note">Starting…</span>}
      {b.status === "downloading" && (
        <>
          <span className="dictation-note">Downloading dictation model… {b.pct}%</span>
          <button onClick={() => void api.modelCancel()}>Cancel</button>
        </>
      )}
      {b.status === "listening" && (
        <>
          <span className="dictation-dot" aria-label="Microphone on" />
          <span className="dictation-time">{elapsed(b.startedAt)}</span>
          <span className="dictation-partial">{b.partial || "Listening…"}</span>
          <button onMouseDown={(e) => e.preventDefault()} onClick={() => void stopDictation()}>
            Stop
          </button>
        </>
      )}
    </div>
  );
}
