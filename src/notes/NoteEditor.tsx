import { useCallback, useEffect, useRef, useState } from "react";
import { basicSetup } from "codemirror";
import { EditorView, keymap } from "@codemirror/view";
import { Compartment, EditorState } from "@codemirror/state";
import { gotoLine } from "@codemirror/search";
import {
  HighlightStyle,
  LanguageDescription,
  indentUnit,
  syntaxHighlighting,
} from "@codemirror/language";
import { languages } from "@codemirror/language-data";
import { tags as t } from "@lezer/highlight";
import { listen } from "@tauri-apps/api/event";
import * as api from "../lib/api";
import { linkExtensions } from "./editorLinks";
import { slashExtension } from "./slashCommands";
import { livePreview } from "./livePreview";
import { noteTask } from "../calendar/noteTask";
import { shareNote } from "./shareNote";
import { noteHistory } from "./history/noteHistory";
import { notesMarkdown } from "./listEditing";
import { attachments } from "./attachments";
import { isMarkdownPath } from "./links";
import { autosave } from "./autosave";
import { claimFile, clientFor, fileUri, lspTarget, releaseFile } from "../code/lsp";
import type { LSPClient } from "@codemirror/lsp-client";
import { forEachDiagnostic, openLintPanel } from "@codemirror/lint";
import type { EditorStatus } from "../code/editorStatus";
import { on } from "../lib/events";
import { loadPrefs, type Prefs } from "../settings/prefs";

/** Tab width and (code files only) line wrapping from Settings → Editor. Notes always wrap. */
const prefExtensions = (p: Prefs, markdown: boolean) => [
  EditorState.tabSize.of(p.tabWidth),
  indentUnit.of(" ".repeat(p.tabWidth)),
  p.wrap && !markdown ? EditorView.lineWrapping : [],
];

/** Editor chrome from the theme tokens in styles.css (and theme/pink.css). */
const editorTheme = EditorView.theme(
  {
    "&": { color: "var(--code-text)", backgroundColor: "var(--bg)" },
    ".cm-content": { caretColor: "var(--text)" },
    ".cm-cursor, .cm-dropCursor": { borderLeftColor: "var(--text)", borderLeftWidth: "2px" },
    "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, ::selection":
      { backgroundColor: "var(--selection)" },
    ".cm-activeLine": { backgroundColor: "rgba(var(--tint), 0.04)" },
    ".cm-gutters": { backgroundColor: "var(--bg)", color: "var(--line-number)", border: "none" },
    ".cm-activeLineGutter": { backgroundColor: "rgba(var(--tint), 0.04)", color: "var(--muted)" },
    ".cm-lineNumbers .cm-gutterElement": { padding: "0 12px 0 14px" },
    ".cm-foldPlaceholder": { backgroundColor: "var(--popover)", border: "1px solid var(--border-strong)", color: "var(--muted)" },
    "&.cm-focused .cm-matchingBracket": { backgroundColor: "var(--accent-soft)", outline: "1px solid var(--accent-line)" },
    ".cm-searchMatch": { backgroundColor: "#ffd60a33", outline: "1px solid #ffd60a80" },
    ".cm-searchMatch.cm-searchMatch-selected": { backgroundColor: "#ffd60a66" },
    ".cm-selectionMatch": { backgroundColor: "rgba(var(--tint), 0.09)" },
    ".cm-panels": { backgroundColor: "var(--chrome)", color: "var(--text)" },
    ".cm-panels.cm-panels-bottom": { borderTop: "1px solid var(--border)" },
    ".cm-tooltip": { backgroundColor: "var(--popover)", border: "1px solid var(--border-strong)", color: "var(--text)" },
    // Completion menus ("/" commands, [[ notes): quiet, no blue; the selected row is a faint overlay.
    ".cm-tooltip.cm-tooltip-autocomplete": {
      backgroundColor: "rgba(var(--glass), 0.92)",
      backdropFilter: "blur(24px) saturate(1.4)",
      border: "none",
      borderRadius: "10px",
      boxShadow: "0 0 0 0.5px rgba(var(--tint), 0.1), 0 10px 30px #00000059",
      padding: "5px",
    },
    ".cm-tooltip-autocomplete > ul": { fontFamily: "-apple-system, BlinkMacSystemFont, system-ui, sans-serif" },
    ".cm-tooltip-autocomplete > ul > li": {
      display: "flex",
      alignItems: "center",
      minHeight: "28px",
      padding: "0 8px !important",
      borderRadius: "6px",
      color: "var(--code-text)",
      fontSize: "13px",
    },
    ".cm-tooltip-autocomplete > ul > li[aria-selected]": { backgroundColor: "rgba(var(--tint), 0.08)", color: "var(--text)" },
    ".cm-completionDetail": {
      marginLeft: "auto",
      paddingLeft: "16px",
      fontStyle: "normal",
      fontFamily: "ui-monospace, Menlo, monospace",
      fontSize: "11px",
      color: "var(--faint)",
    },
    ".cm-completionMatchedText": { textDecoration: "none", color: "var(--text)" },
    ".cm-completionIcon": { display: "none" },
    // The selected command's description sits in one quiet line under the list.
    ".cm-tooltip.cm-completionInfo": {
      position: "absolute",
      top: "100% !important",
      left: "0 !important",
      right: "0",
      margin: "4px 0 0",
      padding: "7px 13px",
      backgroundColor: "rgba(var(--glass), 0.92)",
      border: "none",
      borderRadius: "10px",
      boxShadow: "0 0 0 0.5px rgba(var(--tint), 0.1)",
      color: "var(--faint)",
      fontSize: "11.5px",
      maxWidth: "none",
    },
  },
  { dark: true },
);

// Syntax colours by tag, from the --syn-* theme tokens (Xcode dark / VS Code Light+). basicSetup's default style is only a fallback,
// so this style replaces it everywhere, including Markdown in the Notes editor.
const syntaxColors = HighlightStyle.define([
  { tag: [t.keyword, t.operatorKeyword, t.modifier, t.controlKeyword, t.atom, t.bool], color: "var(--syn-keyword)" },
  { tag: [t.number, t.literal], color: "var(--syn-number)" },
  { tag: [t.string, t.special(t.string), t.character], color: "var(--syn-string)" },
  { tag: [t.regexp, t.escape, t.meta, t.macroName, t.special(t.variableName)], color: "var(--syn-meta)" },
  { tag: [t.typeName, t.className, t.namespace], color: "var(--syn-type)" },
  { tag: [t.definition(t.variableName), t.function(t.definition(t.variableName))], color: "var(--syn-def)" },
  { tag: [t.function(t.variableName), t.function(t.propertyName)], color: "var(--syn-fn)" },
  { tag: [t.definition(t.propertyName), t.attributeName], color: "var(--syn-fn)" },
  { tag: t.tagName, color: "var(--syn-keyword)" },
  { tag: t.comment, color: "var(--syn-comment)", fontStyle: "italic" },
  { tag: t.invalid, color: "var(--syn-invalid)" },
  // Markdown
  { tag: t.heading1, color: "var(--text)", fontWeight: "700", fontSize: "1.3em" },
  { tag: t.heading2, color: "var(--text)", fontWeight: "700", fontSize: "1.15em" },
  { tag: [t.heading3, t.heading4, t.heading5, t.heading6], color: "var(--text)", fontWeight: "700" },
  { tag: t.strong, fontWeight: "700" },
  { tag: t.emphasis, fontStyle: "italic" },
  { tag: t.strikethrough, textDecoration: "line-through" },
  { tag: [t.link, t.url], color: "var(--link)", textDecoration: "underline" },
  { tag: t.monospace, color: "var(--syn-string)" },
  { tag: t.quote, color: "var(--muted)" },
  { tag: [t.processingInstruction, t.contentSeparator], color: "var(--faint)" },
]);

/** Cursor position and error/warning counts, for the Code status bar. */
function statusOf(view: EditorView): Omit<EditorStatus, "lang"> {
  const head = view.state.selection.main.head;
  const line = view.state.doc.lineAt(head);
  let errors = 0;
  let warnings = 0;
  forEachDiagnostic(view.state, (d) => {
    if (d.severity === "error") errors++;
    else if (d.severity === "warning") warnings++;
  });
  return { line: line.number, col: head - line.from + 1, errors, warnings, openProblems: () => openLintPanel(view) };
}

function jumpToLine(view: EditorView, line: number): void {
  const l = view.state.doc.line(Math.min(Math.max(line, 1), view.state.doc.lines));
  view.dispatch({ selection: { anchor: l.from }, scrollIntoView: true });
  view.focus();
}

/** The exact text `append` inserts: a leading newline when the doc is non-empty and lacks one, plus a final newline. */
export function appendText(doc: string, text: string): string {
  return `${doc === "" || doc.endsWith("\n") ? "" : "\n"}${text}\n`;
}

/** True when the inserted line is still exactly where `append` put it. */
export function canRemove(doc: string, ins: Insert): boolean {
  return ins.to <= doc.length && doc.slice(ins.from, ins.to) === ins.text;
}

export interface Insert {
  from: number;
  to: number;
  text: string;
}

export interface NoteEditorHandle {
  save(): Promise<void>;
  /** True when nothing unsaved remains (not dirty, or the write worked); false when a dirty doc could not be saved. */
  flush(): Promise<boolean>;
  append(text: string): Insert;
  remove(ins: Insert): boolean;
  hasFocus(): boolean;
}

export interface NoteEditorProps {
  path: string;
  /** The Code project this file belongs to; undefined in Notes and the browser (no language server). */
  root?: string;
  line?: number;
  onDirty?(dirty: boolean): void;
  /** The full text, once loaded and after every change. */
  onText?(text: string): void;
  onOpenNote(path: string): void;
  onOpenTag(tag: string): void;
  /** Show or hide this note's History panel (⌥⌘Y, palette). */
  onToggleHistory?(): void;
  onReady?(h: NoteEditorHandle | null): void;
  /** Code files only: cursor and problem counts, after every update. */
  onStatus?(s: Omit<EditorStatus, "lang">): void;
}

export function NoteEditor(props: NoteEditorProps) {
  const { path, line, root } = props;
  const host = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const lastSaved = useRef("");
  const lspClient = useRef<{ client: LSPClient; uri: string } | null>(null);
  const dirtyRef = useRef(false);
  const diskChangedRef = useRef(false);
  const [diskChanged, setDiskChanged] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Latest callbacks, so the editor is not rebuilt when a parent re-renders.
  const cb = useRef(props);
  cb.current = props;

  const markDirty = (v: boolean) => {
    dirtyRef.current = v;
    cb.current.onDirty?.(v);
  };
  const markDiskChanged = (v: boolean) => {
    diskChangedRef.current = v;
    setDiskChanged(v);
  };

  const save = useCallback(async () => {
    const view = viewRef.current;
    if (!view || diskChangedRef.current) return;
    const content = view.state.doc.toString();
    try {
      await api.writeText(path, content);
      lastSaved.current = content;
      // Rust's full `cargo check` runs on save; the client does not send this by itself.
      const lsp = lspClient.current;
      if (lsp) {
        lsp.client.sync();
        lsp.client.notification("textDocument/didSave", { textDocument: { uri: lsp.uri } });
      }
      // Text typed while the write ran is still unsaved.
      markDirty(viewRef.current?.state.doc.toString() !== content);
    } catch (e) {
      setError(String(e));
    }
  }, [path]);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let view: EditorView | undefined;
    let off: (() => void) | undefined;
    let offPrefs: (() => void) | undefined;
    let disposed = false;
    let claimedUri: string | null = null;
    // Notes save themselves when typing pauses; code files wait for ⌘S. A reload from disk
    // clears `dirty`, so it does not save. The "Changed on disk" banner blocks every save.
    const auto = isMarkdownPath(path) ? autosave(() => dirtyRef.current && void save()) : null;
    const flushPending = async () => {
      auto?.cancel();
      if (dirtyRef.current) await save();
    };

    void (async () => {
      try {
        // A missing file (today's page before the first capture) opens empty; the first save creates it.
        const text = await api.readText(path).catch((e: unknown) => {
          if (e === "NotFound") return "";
          throw e;
        });
        if (disposed) return;
        lastSaved.current = text;
        cb.current.onText?.(text);
        const language = new Compartment();
        const lsp = new Compartment();
        const prefs = new Compartment();
        view = new EditorView({
          state: EditorState.create({
            doc: text,
            extensions: [
              basicSetup,
              editorTheme,
              syntaxHighlighting(syntaxColors),
              language.of([]),
              lsp.of([]),
              prefs.of(prefExtensions(loadPrefs(), isMarkdownPath(path))),
              isMarkdownPath(path) ? [EditorView.lineWrapping, notesMarkdown(), slashExtension(), livePreview(), noteTask(), attachments(path), shareNote(path, flushPending, setError), noteHistory(flushPending, () => cb.current.onToggleHistory?.())] : [],
              isMarkdownPath(path)
                ? linkExtensions({
                    openNote: (p) => cb.current.onOpenNote(p),
                    openTag: (tag) => cb.current.onOpenTag(tag),
                  })
                : [],
              keymap.of([
                // Cursor / VS Code's Go to Line (CodeMirror's own key, ⌘⌥G, also works).
                { key: "Ctrl-g", run: gotoLine, preventDefault: true },
                {
                  key: "Mod-s",
                  preventDefault: true,
                  run: () => {
                    void save();
                    return true;
                  },
                },
              ]),
              EditorView.updateListener.of((u) => {
                if (!isMarkdownPath(path)) cb.current.onStatus?.(statusOf(u.view));
                if (u.docChanged) {
                  markDirty(true);
                  cb.current.onText?.(u.state.doc.toString());
                  auto?.changed();
                }
              }),
            ],
          }),
          parent: el,
        });
        viewRef.current = view;
        offPrefs = on("prefs-changed", () =>
          view?.dispatch({ effects: prefs.reconfigure(prefExtensions(loadPrefs(), isMarkdownPath(path))) }),
        );
        if (line !== undefined) jumpToLine(view, line);
        if (!isMarkdownPath(path)) cb.current.onStatus?.(statusOf(view));
        cb.current.onReady?.({
          save,
          async flush() {
            if (!dirtyRef.current) return true; // writes nothing, so a missing file is not created
            await save(); // "Changed on disk" or a write error leaves it dirty, banner/error stays up
            return !dirtyRef.current;
          },
          append(text) {
            const v = view!;
            const insert = appendText(v.state.doc.toString(), text);
            const from = v.state.doc.length;
            v.dispatch({ changes: { from, insert } });
            return { from, to: from + insert.length, text: insert };
          },
          remove(ins) {
            const v = view!;
            if (!canRemove(v.state.doc.toString(), ins)) return false;
            v.dispatch({ changes: { from: ins.from, to: ins.to } });
            return true;
          },
          hasFocus: () => view!.hasFocus,
        });

        // Notes load Markdown above, with its list keys; other files load their language here.
        const desc = isMarkdownPath(path) ? null : LanguageDescription.matchFilename(languages, path);
        if (desc) {
          void desc
            .load()
            .then((support) => {
              if (!disposed && viewRef.current) {
                viewRef.current.dispatch({ effects: language.reconfigure(support.language) });
              }
            })
            .catch(() => {});
        }

        // Underlines come from the project's language server, once it is up; notes and files outside a project never get one.
        const target = root ? lspTarget(path) : null;
        if (root && target) {
          const uri = fileUri(path);
          void clientFor(target.language, root).then((client) => {
            if (!client || disposed || !viewRef.current || !claimFile(uri)) return;
            claimedUri = uri;
            lspClient.current = { client, uri };
            viewRef.current.dispatch({ effects: lsp.reconfigure(client.plugin(uri, target.languageId)) });
          });
        }

        off = await listen<{ paths: string[] }>("fs://changed", async (ev) => {
          if (!ev.payload.paths.includes(path)) return;
          let disk: string;
          try {
            disk = await api.readText(path);
          } catch {
            return;
          }
          if (disk === lastSaved.current) return; // our own save
          if (dirtyRef.current) {
            markDiskChanged(true);
            return;
          }
          const v = viewRef.current;
          if (!v) return;
          lastSaved.current = disk;
          v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: disk } });
          markDirty(false);
        });
        if (disposed) off?.();
      } catch (e) {
        if (!disposed) setError(String(e));
      }
    })();

    return () => {
      disposed = true;
      if (claimedUri) releaseFile(claimedUri);
      lspClient.current = null;
      auto?.cancel();
      off?.();
      offPrefs?.();
      cb.current.onReady?.(null);
      viewRef.current = null;
      view?.destroy();
    };
    // One editor per panel; `line` changes are handled by the effect below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, save]);

  useEffect(() => {
    if (line !== undefined && viewRef.current) {
      jumpToLine(viewRef.current, line);
    }
  }, [line]);

  const reload = async () => {
    const v = viewRef.current;
    if (!v) return;
    try {
      const disk = await api.readText(path);
      lastSaved.current = disk;
      v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: disk } });
      markDirty(false);
      markDiskChanged(false);
    } catch (e) {
      setError(String(e));
    }
  };

  return (
    <>
      {diskChanged && (
        <div className="editor-banner">
          <span>Changed on disk —</span>
          <button onClick={() => void reload()}>Reload</button>
          <button onClick={() => markDiskChanged(false)}>Keep mine</button>
        </div>
      )}
      {error && (
        <div className="editor-error" onClick={() => setError(null)}>
          {error}
        </div>
      )}
      <div className={isMarkdownPath(path) ? "editor-host notes" : "editor-host"} ref={host} />
    </>
  );
}
