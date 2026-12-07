import { syntaxTree } from "@codemirror/language";
import { EditorState, type Extension, type Range } from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin, WidgetType, type DecorationSet, type ViewUpdate } from "@codemirror/view";

// CSS classes used (styled elsewhere): cm-h1 cm-h2 cm-h3, cm-quote, cm-task, cm-task-done,
// cm-bullet (line classes); cm-checkbox with a data-done attribute (widget).

export type Spec =
  | { kind: "line"; at: number; cls: string }
  | { kind: "hide"; from: number; to: number }
  | { kind: "checkbox"; from: number; to: number; done: boolean };

const TASK = /^(\s*[-*+]\s+)\[([ xX])\]/;

/** `- [ ] x` <-> `- [x] x`; any other line is returned unchanged. */
export function toggleTask(line: string): string {
  const m = TASK.exec(line);
  if (!m) return line;
  return m[1] + (m[2] === " " ? "[x]" : "[ ]") + line.slice(m[0].length);
}

/** Plain description of the decorations for [from, to]; no DOM, so it can be tested in node.
 *  Without focus no line is raw: an editor that just opened has its cursor on line 1. */
export function previewSpecs(state: EditorState, from: number, to: number, focused = true): Spec[] {
  const { doc } = state;
  const cursorLines = new Set<number>();
  for (const r of focused ? state.selection.ranges : []) {
    for (let n = doc.lineAt(r.from).number; n <= doc.lineAt(r.to).number; n++) cursorLines.add(n);
  }
  const specs: Spec[] = [];
  const raw = (pos: number) => cursorLines.has(doc.lineAt(pos).number);
  // Hides [a, b) and the single space after it, unless the line has the cursor.
  const hide = (a: number, b: number, withSpace = false) => {
    // A plugin's replace decoration may not cross a line break (CodeMirror throws), e.g. `[a](\nurl)`.
    if (raw(a) || raw(b) || doc.lineAt(a).number !== doc.lineAt(b).number) return;
    if (withSpace && doc.sliceString(b, b + 1) === " ") b++;
    if (a < b) specs.push({ kind: "hide", from: a, to: b });
  };
  const line = (at: number, cls: string) => specs.push({ kind: "line", at: doc.lineAt(at).from, cls });

  syntaxTree(state).iterate({
    from,
    to,
    enter(node) {
      const name = node.name;
      const h = /^ATXHeading([1-6])$/.exec(name) ?? /^SetextHeading([12])$/.exec(name);
      if (h) {
        line(node.from, `cm-h${Math.min(Number(h[1]), 3)}`);
      } else if (name === "HeaderMark") {
        hide(node.from, node.to, true);
      } else if (name === "QuoteMark") {
        line(node.from, "cm-quote");
        hide(node.from, node.to, true);
      } else if (name === "ListMark") {
        if (node.node.parent?.parent?.name !== "BulletList") return;
        // Tasks are matched by text: markdown() without GFM has no Task nodes.
        const task = /^[-*+] \[([ xX])\]/.exec(doc.sliceString(node.from, doc.lineAt(node.from).to));
        if (task) {
          const done = task[1] !== " ";
          line(node.from, "cm-task");
          if (done) line(node.from, "cm-task-done");
          if (!raw(node.from)) specs.push({ kind: "checkbox", from: node.from, to: node.from + task[0].length, done });
        } else {
          // Notion style: the dot replaces the dash on every line, the cursor's included.
          line(node.from, "cm-bullet");
          const end = doc.sliceString(node.to, node.to + 1) === " " ? node.to + 1 : node.to;
          specs.push({ kind: "hide", from: node.from, to: end });
        }
      } else if (name === "EmphasisMark") {
        hide(node.from, node.to);
      } else if (name === "CodeMark") {
        if (node.node.parent?.name === "InlineCode") hide(node.from, node.to);
      } else if (name === "Link") {
        const marks = node.node.getChildren("LinkMark");
        if (marks.length >= 2 && node.node.getChild("URL")) {
          hide(marks[0].from, marks[0].to);
          hide(marks[1].from, node.to); // "](url)"
        }
      }
    },
  });
  return specs;
}

class CheckboxWidget extends WidgetType {
  constructor(readonly done: boolean) {
    super();
  }
  eq(other: CheckboxWidget) {
    return other.done === this.done;
  }
  toDOM(view: EditorView) {
    const el = document.createElement("span");
    el.className = "cm-checkbox";
    el.setAttribute("data-done", String(this.done));
    el.addEventListener("mousedown", (e) => {
      e.preventDefault();
      const l = view.state.doc.lineAt(view.posAtDOM(el));
      const next = toggleTask(l.text);
      if (next !== l.text) view.dispatch({ changes: { from: l.from, to: l.to, insert: next } });
    });
    return el;
  }
  ignoreEvent() {
    return true;
  }
}

const hidden = Decoration.replace({});
const lineDeco = new Map<string, Decoration>();

function build(view: EditorView): DecorationSet {
  const out: Range<Decoration>[] = [];
  for (const { from, to } of view.visibleRanges) {
    for (const s of previewSpecs(view.state, from, to, view.hasFocus)) {
      if (s.kind === "line") {
        let d = lineDeco.get(s.cls);
        if (!d) lineDeco.set(s.cls, (d = Decoration.line({ class: s.cls })));
        out.push(d.range(s.at));
      } else if (s.kind === "hide") {
        out.push(hidden.range(s.from, s.to));
      } else {
        out.push(Decoration.replace({ widget: new CheckboxWidget(s.done) }).range(s.from, s.to));
      }
    }
  }
  return Decoration.set(out, true); // sorts; overlapping visible ranges may duplicate, which is harmless
}

/** Live look for Markdown: heading sizes, checkboxes, and hidden marks off the cursor's line. */
export function livePreview(): Extension {
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      constructor(view: EditorView) {
        this.decorations = build(view);
      }
      update(u: ViewUpdate) {
        if (u.docChanged || u.selectionSet || u.focusChanged || u.viewportChanged || syntaxTree(u.startState) !== syntaxTree(u.state)) {
          this.decorations = build(u.view);
        }
      }
    },
    { decorations: (v) => v.decorations },
  );
}
