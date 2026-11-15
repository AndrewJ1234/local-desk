// Images and files in notes (spec 2026-11-15-notes-attachments-design.md): ⌘V, Finder drops,
// "/" → File…, images under their line, and other files as one row that opens them.
// All file work is in Rust (attachments.rs); this module only sends bytes, tickets and links.
import { Facet, type Extension, type Range, type Text } from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin, WidgetType, type DecorationSet, type ViewUpdate } from "@codemirror/view";
import * as api from "../lib/api";

/** The note an editor shows; attachments are linked relative to it. */
const noteFacet = Facet.define<string, string>({ combine: (v) => v[0] ?? "" });

export type AttachLine = { kind: "image" | "file"; link: string; name: string };

function nameOf(link: string): string {
  const last = link.split("/").pop() ?? link;
  try {
    return decodeURIComponent(last);
  } catch {
    return last;
  }
}

/**
 * `![…](link)` or `[…](link)` alone on its line, with a link inside the notes folder. A plain link
 * counts only when it points into an `attachments/` folder, so links to notes stay links.
 */
export function attachLine(text: string): AttachLine | null {
  const m = /^\s*(!?)\[[^\]]*\]\(([^()\s]+)\)\s*$/.exec(text);
  if (!m) return null;
  const link = m[2];
  if (/^[a-z][a-z0-9+.-]*:/i.test(link) || link.startsWith("/") || link.startsWith("#")) return null;
  if (m[1]) return { kind: "image", link, name: nameOf(link) };
  return /(^|\/)attachments\//.test(link) ? { kind: "file", link, name: nameOf(link) } : null;
}

/** The change that puts `lines` on their own lines: into an empty line, else after the line at `pos`. */
export function linesAfter(doc: Text, pos: number, lines: string[]) {
  const l = doc.lineAt(pos);
  const block = lines.join("\n");
  const insert = l.text.trim() === "" ? block : `\n${block}`;
  return { changes: { from: l.to, insert }, selection: { anchor: l.to + insert.length } };
}

/** A file in the notes folder's `attachments/` (from ⌘P or search) as a note and link for Rust. */
export function attachmentLinkOf(hit: api.FileHit): { note: string; link: string } | null {
  if (hit.root !== "notes" || !hit.rel.startsWith("attachments/")) return null;
  const notes = hit.path.slice(0, hit.path.length - hit.rel.length - 1);
  return { note: `${notes}/_.md`, link: hit.rel.split("/").map(encodeURIComponent).join("/") };
}

/** The parts of an editor an attach needs. */
type AttachView = Pick<EditorView, "state" | "dispatch">;

/** Runs an attach, then inserts its lines at `pos` and reports what failed. */
async function attachAt(view: AttachView, pos: number, run: () => Promise<api.Attached>): Promise<void> {
  try {
    const r = await run();
    if (r.lines.length) view.dispatch(linesAfter(view.state.doc, Math.min(pos, view.state.doc.length), r.lines));
    if (r.errors.length) window.alert(r.errors.join("\n"));
  } catch (e) {
    window.alert(api.errorText(e));
  }
}

/** "/" → File…: the macOS picker (in Rust), then the chosen files at `pos`. */
export function pickFiles(view: AttachView, pos: number): void {
  void attachAt(view, pos, () => api.attachPick(view.state.facet(noteFacet)));
}

async function pasteFiles(note: string, files: File[]): Promise<api.Attached> {
  const out: api.Attached = { lines: [], errors: [] };
  for (const f of files) {
    try {
      out.lines.push(await api.attachBytes(note, f));
    } catch (e) {
      out.errors.push(api.errorText(e));
    }
  }
  return out;
}

// One listener for Finder drops; it finds the note editor under the drop point, if any.
const views = new Set<EditorView>();
let listening = false;
function listenForDrops(): void {
  if (listening) return;
  listening = true;
  void api.onAttachDropped(({ ticket, x, y }) => {
    const dpr = window.devicePixelRatio || 1;
    const at = { x: x / dpr, y: y / dpr };
    const el = document.elementFromPoint(at.x, at.y);
    const view = [...views].find((v) => el && v.dom.contains(el));
    if (!view) return; // not on a note: the ticket expires and nothing is copied
    const pos = view.posAtCoords(at) ?? view.state.doc.length;
    void attachAt(view, pos, () => api.attachDrop(ticket, view.state.facet(noteFacet)));
  });
}

// ponytail: small shared cache of image data URLs; a per-note cache if memory ever matters.
const imageCache = new Map<string, string>();
const CACHE_MAX = 24;
async function imageUrl(note: string, link: string): Promise<string> {
  const key = `${note}\n${link}`;
  const hit = imageCache.get(key);
  if (hit) return hit;
  const url = await api.attachmentData(note, link);
  imageCache.set(key, url);
  if (imageCache.size > CACHE_MAX) imageCache.delete(imageCache.keys().next().value!);
  return url;
}

class ImageWidget extends WidgetType {
  constructor(
    readonly note: string,
    readonly a: AttachLine,
  ) {
    super();
  }
  eq(o: ImageWidget) {
    return o.note === this.note && o.a.link === this.a.link;
  }
  toDOM() {
    const box = document.createElement("span");
    box.className = "cm-attach-image";
    const img = document.createElement("img");
    img.alt = this.a.name;
    img.title = "⌘-click to open";
    img.addEventListener("click", (e) => {
      if (e.metaKey) void api.openAttachment(this.note, this.a.link).catch((err) => window.alert(api.errorText(err)));
    });
    imageUrl(this.note, this.a.link)
      .then((url) => (img.src = url))
      .catch(() => {
        box.className = "cm-attach-missing";
        box.textContent = `Image not found: ${this.a.name}`;
      });
    box.append(img);
    return box;
  }
  ignoreEvent() {
    return true;
  }
}

const DOC_ICON =
  '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zM14 3v5h5"/></svg>';

class FileWidget extends WidgetType {
  constructor(
    readonly note: string,
    readonly a: AttachLine,
  ) {
    super();
  }
  eq(o: FileWidget) {
    return o.note === this.note && o.a.link === this.a.link;
  }
  toDOM() {
    const row = document.createElement("span");
    row.className = "cm-attach-file";
    row.title = "Open";
    row.innerHTML = DOC_ICON;
    row.append(this.a.name);
    row.addEventListener("click", () =>
      void api.openAttachment(this.note, this.a.link).catch((err) => window.alert(api.errorText(err))),
    );
    return row;
  }
  ignoreEvent() {
    return true;
  }
}

const srcLine = Decoration.line({ class: "cm-attach-src" });

function build(view: EditorView): DecorationSet {
  const { state } = view;
  const note = state.facet(noteFacet);
  const cursorLines = new Set(state.selection.ranges.map((r) => state.doc.lineAt(r.head).number));
  const out: Range<Decoration>[] = [];
  for (const { from, to } of view.visibleRanges) {
    for (let pos = from; pos <= to; ) {
      const line = state.doc.lineAt(pos);
      const a = attachLine(line.text);
      if (a?.kind === "image") {
        if (!cursorLines.has(line.number)) out.push(srcLine.range(line.from));
        out.push(Decoration.widget({ widget: new ImageWidget(note, a), side: 1 }).range(line.to));
      } else if (a?.kind === "file" && !cursorLines.has(line.number)) {
        out.push(Decoration.replace({ widget: new FileWidget(note, a) }).range(line.from, line.to));
      }
      pos = line.to + 1;
    }
  }
  return Decoration.set(out, true);
}

/** Attachments in the note at `note`: paste, Finder drops, and images and file rows. */
export function attachments(note: string): Extension {
  listenForDrops();
  return [
    noteFacet.of(note),
    EditorView.domEventHandlers({
      paste(e, view) {
        const files = [...(e.clipboardData?.files ?? [])];
        if (!files.length) return false; // text: the normal paste
        e.preventDefault();
        const pos = view.state.selection.main.head;
        void attachAt(view, pos, () => pasteFiles(note, files));
        return true;
      },
    }),
    ViewPlugin.fromClass(
      class {
        decorations: DecorationSet;
        constructor(readonly view: EditorView) {
          views.add(view);
          this.decorations = build(view);
        }
        update(u: ViewUpdate) {
          if (u.docChanged || u.selectionSet || u.viewportChanged) this.decorations = build(u.view);
        }
        destroy() {
          views.delete(this.view);
        }
      },
      { decorations: (p) => p.decorations },
    ),
  ];
}
