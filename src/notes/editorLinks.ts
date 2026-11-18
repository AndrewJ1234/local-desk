import { Decoration, EditorView, ViewPlugin, type DecorationSet, type ViewUpdate } from "@codemirror/view";
import { EditorState, type Extension } from "@codemirror/state";
import * as api from "../lib/api";
import { findLinks, findTags, resolveLink } from "./links";
import { webLinkAt } from "./webLink";
import { openInBrowser } from "../browser/open";

const linkMark = Decoration.mark({ class: "cm-wikilink" });
const tagMark = Decoration.mark({ class: "cm-tag" });

// ponytail: rescans the whole document on each change; scan only visible ranges if large notes lag.
function marks(state: EditorState): DecorationSet {
  const text = state.doc.toString();
  return Decoration.set(
    [
      ...findLinks(text).map((l) => linkMark.range(l.from, l.to)),
      ...findTags(text).map((t) => tagMark.range(t.from, t.to)),
    ],
    true,
  );
}

const stem = (rel: string) => rel.replace(/\.md$/i, "").split("/").pop() ?? rel;

/** Opens the note a link points to, or creates `notes/<name>.md` when there is none. */
async function followLink(name: string, openNote: (path: string) => void): Promise<void> {
  const hit = resolveLink(name, await api.listNotes());
  if (hit) return openNote(hit.path);
  try {
    const path = await api.createNote(name);
    await api.writeText(path, `# ${name}\n`);
    openNote(path);
  } catch (e) {
    window.alert(`Cannot create "${name}": ${String(e)}`);
  }
}

// Structural types for CodeMirror's completion API (provided by basicSetup).
interface CompletionContext {
  matchBefore(re: RegExp): { from: number; to: number; text: string } | null;
}

async function noteCompletions(ctx: CompletionContext) {
  const m = ctx.matchBefore(/\[\[[^\]|\n]*$/);
  if (!m) return null;
  const notes = await api.listNotes();
  return {
    from: m.from + 2,
    options: notes.map((n) => ({ label: stem(n.rel), detail: n.rel, apply: `${stem(n.rel)}]]` })),
    validFor: /^[^\]|\n]*$/,
  };
}

/** Styled `[[links]]` and `#tags`; ⌘-click follows them; `[[` completes note names. */
export function linkExtensions(opts: {
  openNote(path: string): void;
  openTag(tag: string): void;
}): Extension[] {
  const decorations = ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      private onKey = (e: KeyboardEvent) => this.view.dom.classList.toggle("mod-held", e.metaKey);
      private onBlur = () => this.view.dom.classList.remove("mod-held");
      constructor(private view: EditorView) {
        this.decorations = marks(view.state);
        window.addEventListener("keydown", this.onKey);
        window.addEventListener("keyup", this.onKey);
        window.addEventListener("blur", this.onBlur);
      }
      update(u: ViewUpdate) {
        if (u.docChanged) this.decorations = marks(u.state);
      }
      destroy() {
        window.removeEventListener("keydown", this.onKey);
        window.removeEventListener("keyup", this.onKey);
        window.removeEventListener("blur", this.onBlur);
      }
    },
    { decorations: (v) => v.decorations },
  );

  const click = EditorView.domEventHandlers({
    mousedown(e, view) {
      if (!e.metaKey) return false;
      const pos = view.posAtCoords({ x: e.clientX, y: e.clientY });
      if (pos === null) return false;
      const text = view.state.doc.toString();
      const link = findLinks(text).find((l) => pos >= l.from && pos < l.to);
      if (link) {
        const name = text.slice(link.from + 2, link.to - 2).split("|")[0].trim();
        void followLink(name, opts.openNote);
        e.preventDefault();
        return true;
      }
      const tag = findTags(text).find((t) => pos >= t.from && pos < t.to);
      if (tag) {
        opts.openTag(tag.tag);
        e.preventDefault();
        return true;
      }
      const url = webLinkAt(text, pos);
      if (url) {
        openInBrowser(url);
        e.preventDefault();
        return true;
      }
      return false;
    },
  });

  return [decorations, click, EditorState.languageData.of(() => [{ autocomplete: noteCompletions }])];
}
