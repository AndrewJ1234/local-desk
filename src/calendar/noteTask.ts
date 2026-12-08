import type { Extension, Range } from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin, WidgetType, type DecorationSet, type ViewUpdate } from "@codemirror/view";
import { on } from "../lib/events";
import * as api from "../lib/api";
import { parseQuickAdd } from "./quickAdd";

// Pure helpers tracking a Markdown task line that was sent to Apple Reminders.
export const MARKER = /\s<!-- reminder:([^ >]+) -->$/;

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

export function tickDone(doc: string, doneIds: Set<string>): string {
  return doc
    .split("\n")
    .map((line) => {
      const id = markerId(line);
      return id !== null && doneIds.has(id) ? line.replace("- [ ] ", "- [x] ") : line;
    })
    .join("\n");
}

class InReminders extends WidgetType {
  eq() {
    return true;
  }
  toDOM() {
    const el = document.createElement("span");
    el.className = "cm-in-reminders";
    el.textContent = "in Reminders";
    el.style.cssText = "opacity:.4;font-size:.85em;margin-left:.5em";
    return el;
  }
}
const label = Decoration.replace({ widget: new InReminders() });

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

/** Send the cursor's task line to Reminders; never throws. */
async function send(view: EditorView) {
  try {
    const line = view.state.doc.lineAt(view.state.selection.main.head);
    if (shouldSend(line.text) !== "send") return;
    const q = parseQuickAdd("remind me " + taskText(line.text), new Date());
    if (q.kind !== "reminder") return;
    const saved = await api.reminderSave({
      id: "", title: q.title, due_ms: q.due ? q.due.getTime() : null, due_has_time: q.dueHasTime,
      completed: false, list_id: "", list: "", notes: "",
    });
    // Re-find the line: the doc may have changed while saving.
    const cur = view.state.doc.lineAt(Math.min(line.from, view.state.doc.length));
    if (cur.text !== line.text) return;
    view.dispatch({ changes: { from: cur.from, to: cur.to, insert: withMarker(cur.text, saved.id) } });
  } catch {
    // access off or save failed: nothing to do
  }
}

/** Tick tasks whose Reminder was completed. */
async function syncDone(view: EditorView) {
  try {
    const ids = view.state.doc.toString().split("\n").map(markerId).filter((i): i is string => i !== null);
    if (!ids.length) return;
    const done = new Set(await api.remindersDone(ids));
    const doc = view.state.doc;
    const ticked = tickDone(doc.toString(), done).split("\n");
    const changes = [];
    for (let n = 1; n <= doc.lines; n++) {
      const l = doc.line(n);
      if (ticked[n - 1] !== l.text) changes.push({ from: l.from, to: l.to, insert: ticked[n - 1] });
    }
    if (changes.length) view.dispatch({ changes });
  } catch {
    // access off: leave the note alone
  }
}

export function noteTask(): Extension {
  return [
    ViewPlugin.fromClass(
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
    ),
    EditorView.domEventHandlers({
      focus(_, view) {
        lastFocused = view;
      },
    }),
  ];
}
