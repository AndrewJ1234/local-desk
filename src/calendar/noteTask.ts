import { StateEffect, StateField, Transaction, type Extension, type Range } from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin, WidgetType, type DecorationSet, type ViewUpdate } from "@codemirror/view";
import { on } from "../lib/events";
import * as api from "../lib/api";
import { parseQuickAdd } from "./quickAdd";

// Pure helpers tracking a Markdown task line that was sent to Apple Reminders.
export const MARKER = /\s<!-- reminder:([^ >]+) -->\s*$/;

const OPEN_TASK = /^\s*- \[ \] (.*)$/;

export function taskText(line: string): string | null {
  const m = OPEN_TASK.exec(line);
  return m ? m[1].replace(MARKER, "") : null;
}

export function markerId(line: string): string | null {
  return MARKER.exec(line)?.[1] ?? null;
}

export function withMarker(line: string, id: string): string {
  return `${line} <!-- reminder:${id} -->`;
}

export function shouldSend(line: string): "already" | "send" | "not-task" {
  if (markerId(line) !== null) return "already";
  return taskText(line) === null ? "not-task" : "send";
}

const OPEN_BOX = /^(\s*- )\[ \]/;

/** Offset of the `[` to tick in `line`, or null when it is not an open task whose marker id is in doneIds. */
export function tickOffset(line: string, doneIds: Set<string>): number | null {
  const id = markerId(line);
  const m = OPEN_BOX.exec(line);
  return id !== null && doneIds.has(id) && m ? m[1].length : null;
}

export function tickDone(doc: string, doneIds: Set<string>): string {
  return doc
    .split("\n")
    .map((line) => {
      const at = tickOffset(line, doneIds);
      return at === null ? line : line.slice(0, at) + "[x]" + line.slice(at + 3);
    })
    .join("\n");
}

/** Index of the line that still holds `text`: the hint if it matches, else the only match; else null. */
export function findLine(docLines: string[], hintIndex: number, text: string): number | null {
  if (docLines[hintIndex] === text) return hintIndex;
  const hits = docLines.flatMap((l, i) => (l === text ? [i] : []));
  return hits.length === 1 ? hits[0] : null;
}

class InReminders extends WidgetType {
  eq() {
    return true;
  }
  toDOM() {
    const el = document.createElement("span");
    el.className = "cm-in-reminders";
    el.textContent = "in Reminders";
    el.style.cssText = "font-size:.85em;margin-left:.5em";
    return el;
  }
}
const label = Decoration.replace({ widget: new InReminders() });

class SendFailed extends WidgetType {
  eq() {
    return true;
  }
  toDOM() {
    const el = document.createElement("span");
    el.className = "cm-send-failed";
    el.textContent = "Couldn't send to Reminders";
    return el;
  }
}
const FLASH_MS = 1200;
const FAIL_MS = 4000;
/** Position to show the failure note at, or null to clear it. */
const failAt = StateEffect.define<number | null>();
const failNote = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(v, tr) {
    for (const e of tr.effects) {
      if (e.is(failAt)) return e.value === null ? Decoration.none : Decoration.set([Decoration.widget({ widget: new SendFailed(), side: 1 }).range(e.value)]);
    }
    return v.map(tr.changes);
  },
  provide: (f) => EditorView.decorations.from(f),
});

/** Briefly highlight the "in Reminders" label on the line numbered `n`. */
function flashLabel(view: EditorView, n: number) {
  for (const el of view.contentDOM.querySelectorAll<HTMLElement>(".cm-in-reminders")) {
    if (view.state.doc.lineAt(view.posAtDOM(el)).number !== n) continue;
    el.classList.add("flash");
    setTimeout(() => el.classList.remove("flash"), FLASH_MS);
  }
}

function labels(view: EditorView): DecorationSet {
  const out: Range<Decoration>[] = [];
  for (const { from, to } of view.visibleRanges) {
    for (let pos = from; pos <= to; ) {
      const line = view.state.doc.lineAt(pos);
      const m = MARKER.exec(line.text);
      if (m) out.push(label.range(line.from + m.index, line.to));
      pos = line.to + 1;
    }
  }
  return Decoration.set(out);
}

let lastFocused: EditorView | null = null;

const sending = new Set<string>();

/** Send the cursor's task line to Reminders; never throws. */
async function send(view: EditorView) {
  const line = view.state.doc.lineAt(view.state.selection.main.head);
  const verdict = shouldSend(line.text);
  if (verdict === "already") flashLabel(view, line.number);
  if (verdict !== "send" || sending.has(line.text)) return;
  sending.add(line.text);
  try {
    const q = parseQuickAdd("remind me " + taskText(line.text), new Date());
    if (q.kind !== "reminder") return;
    const saved = await api.reminderSave({
      id: "", title: q.title, due_ms: q.due ? q.due.getTime() : null, due_has_time: q.dueHasTime,
      completed: false, list_id: "", list: "", notes: "",
    });
    // The doc may have changed while saving: re-find the line, never guess.
    const doc = view.state.doc;
    const lines = doc.toString().split("\n");
    const i = findLine(lines, line.number - 1, line.text);
    if (i === null) return;
    const cur = doc.line(i + 1);
    view.dispatch({ changes: { from: cur.from, to: cur.to, insert: withMarker(cur.text, saved.id) }, annotations: Transaction.addToHistory.of(false) });
  } catch {
    // access off or save failed: say so briefly at the end of the line
    view.dispatch({ effects: failAt.of(view.state.doc.lineAt(Math.min(line.from, view.state.doc.length)).to) });
    setTimeout(() => view.dom.isConnected && view.dispatch({ effects: failAt.of(null) }), FAIL_MS);
  } finally {
    sending.delete(line.text);
  }
}

/** Tick tasks whose Reminder was completed. */
async function syncDone(view: EditorView) {
  try {
    const ids = view.state.doc.toString().split("\n").map(markerId).filter((i): i is string => i !== null);
    if (!ids.length) return;
    const done = new Set(await api.remindersDone(ids));
    const doc = view.state.doc;
    const changes = [];
    for (let n = 1; n <= doc.lines; n++) {
      const l = doc.line(n);
      const at = tickOffset(l.text, done);
      if (at !== null) changes.push({ from: l.from + at, to: l.from + at + 3, insert: "[x]" });
    }
    if (changes.length) view.dispatch({ changes, annotations: Transaction.addToHistory.of(false) });
  } catch {
    // access off: leave the note alone
  }
}

export function noteTask(): Extension {
  const plugin = ViewPlugin.fromClass(
      class {
        decorations: DecorationSet;
        off: () => void;
        constructor(readonly view: EditorView) {
          this.decorations = labels(view);
          this.off = on("send-task-to-reminders", () => {
            if (lastFocused === view) void send(view);
          });
          void syncDone(view);
        }
        update(u: ViewUpdate) {
          if (u.docChanged || u.viewportChanged) this.decorations = labels(u.view);
        }
        destroy() {
          this.off();
          if (lastFocused === this.view) lastFocused = null;
        }
      },
      { decorations: (p) => p.decorations },
    );
  return [
    plugin,
    failNote,
    EditorView.atomicRanges.of((v) => v.plugin(plugin)?.decorations ?? Decoration.none),
    EditorView.domEventHandlers({
      focus(_, view) {
        lastFocused = view;
      },
    }),
  ];
}
