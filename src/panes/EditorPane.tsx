import { useCallback, useEffect, useRef, useState } from "react";
import type { IDockviewPanelProps } from "dockview-react";
import { basicSetup } from "codemirror";
import { EditorView, keymap } from "@codemirror/view";
import { Compartment, EditorState } from "@codemirror/state";
import {
  HighlightStyle,
  LanguageDescription,
  syntaxHighlighting,
} from "@codemirror/language";
import { languages } from "@codemirror/language-data";
import { tags as t } from "@lezer/highlight";
import { listen } from "@tauri-apps/api/event";
import * as api from "../lib/api";
import { basename, openPane, setPanelDirty, workspaceOf, type PaneParams } from "../shell/panes";
import { linkExtensions } from "../notes/editorLinks";
import { slashExtension } from "../notes/slashCommands";
import { livePreview } from "../notes/livePreview";
import { notesMarkdown } from "../notes/listEditing";
import { attachments } from "../notes/attachments";
import { isMarkdownPath } from "../notes/links";
import { autosave } from "../notes/autosave";
import { Connections } from "../notes/Connections";
import { adjacentDaily, isDailyPath } from "../notes/daily";

type EditorParams = Extract<PaneParams, { kind: "editor" }>;

/** Editor chrome in the macOS dark palette; mirrors the :root tokens in styles.css. */
const editorTheme = EditorView.theme(
  {
    "&": { color: "#dcdce0", backgroundColor: "#1e1e20" },
    ".cm-content": { caretColor: "#f5f5f7" },
    ".cm-cursor, .cm-dropCursor": { borderLeftColor: "#f5f5f7", borderLeftWidth: "2px" },
    "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, ::selection":
      { backgroundColor: "#0a84ff61" },
    ".cm-activeLine": { backgroundColor: "#ffffff0a" },
    ".cm-gutters": { backgroundColor: "#1e1e20", color: "#6e6e73", border: "none" },
    ".cm-activeLineGutter": { backgroundColor: "#ffffff0a", color: "#a1a1a6" },
    ".cm-lineNumbers .cm-gutterElement": { padding: "0 12px 0 14px" },
    ".cm-foldPlaceholder": { backgroundColor: "#2c2c2e", border: "1px solid #ffffff24", color: "#a1a1a6" },
    "&.cm-focused .cm-matchingBracket": { backgroundColor: "#0a84ff33", outline: "1px solid #0a84ff99" },
    ".cm-searchMatch": { backgroundColor: "#ffd60a33", outline: "1px solid #ffd60a80" },
    ".cm-searchMatch.cm-searchMatch-selected": { backgroundColor: "#ffd60a66" },
    ".cm-selectionMatch": { backgroundColor: "#ffffff17" },
    ".cm-panels": { backgroundColor: "#2a2a2c", color: "#f5f5f7" },
    ".cm-panels.cm-panels-bottom": { borderTop: "1px solid #ffffff14" },
    ".cm-tooltip": { backgroundColor: "#2c2c2e", border: "1px solid #ffffff24", color: "#f5f5f7" },
    // Completion menus ("/" commands, [[ notes): quiet, no blue; the selected row is a faint overlay.
    ".cm-tooltip.cm-tooltip-autocomplete": {
      backgroundColor: "#28282aeb",
      backdropFilter: "blur(24px) saturate(1.4)",
      border: "none",
      borderRadius: "10px",
      boxShadow: "0 0 0 0.5px #ffffff1a, 0 10px 30px #00000059",
      padding: "5px",
    },
    ".cm-tooltip-autocomplete > ul": { fontFamily: "-apple-system, BlinkMacSystemFont, system-ui, sans-serif" },
    ".cm-tooltip-autocomplete > ul > li": {
      display: "flex",
      alignItems: "center",
      minHeight: "28px",
      padding: "0 8px !important",
      borderRadius: "6px",
      color: "#d1d1d6",
      fontSize: "13px",
    },
    ".cm-tooltip-autocomplete > ul > li[aria-selected]": { backgroundColor: "#ffffff14", color: "#f5f5f7" },
    ".cm-completionDetail": {
      marginLeft: "auto",
      paddingLeft: "16px",
      fontStyle: "normal",
      fontFamily: "ui-monospace, Menlo, monospace",
      fontSize: "11px",
      color: "#5c5c61",
    },
    ".cm-completionMatchedText": { textDecoration: "none", color: "#f5f5f7" },
    ".cm-completionIcon": { display: "none" },
    // The selected command's description sits in one quiet line under the list.
    ".cm-tooltip.cm-completionInfo": {
      position: "absolute",
      top: "100% !important",
      left: "0 !important",
      right: "0",
      margin: "4px 0 0",
      padding: "7px 13px",
      backgroundColor: "#28282aeb",
      border: "none",
      borderRadius: "10px",
      boxShadow: "0 0 0 0.5px #ffffff1a",
      color: "#7c7c82",
      fontSize: "11.5px",
      maxWidth: "none",
    },
  },
  { dark: true },
);

// Xcode-style dark syntax colours, by tag. basicSetup's default style is only a fallback,
// so this style replaces it everywhere, including Markdown in the Notes editor.
const darkHighlight = HighlightStyle.define([
  { tag: [t.keyword, t.operatorKeyword, t.modifier, t.controlKeyword, t.atom, t.bool], color: "#fc5fa3" },
  { tag: [t.number, t.literal], color: "#d0bf69" },
  { tag: [t.string, t.special(t.string), t.character], color: "#fc6a5d" },
  { tag: [t.regexp, t.escape, t.meta, t.macroName, t.special(t.variableName)], color: "#fd8f3f" },
  { tag: [t.typeName, t.className, t.namespace], color: "#5dd8ff" },
  { tag: [t.definition(t.variableName), t.function(t.definition(t.variableName))], color: "#41a1c0" },
  { tag: [t.function(t.variableName), t.function(t.propertyName)], color: "#67b7a4" },
  { tag: [t.definition(t.propertyName), t.attributeName], color: "#67b7a4" },
  { tag: t.tagName, color: "#fc5fa3" },
  { tag: t.comment, color: "#7f8c98", fontStyle: "italic" },
  { tag: t.invalid, color: "#ff453a" },
  // Markdown
  { tag: t.heading1, color: "#f5f5f7", fontWeight: "700", fontSize: "1.3em" },
  { tag: t.heading2, color: "#f5f5f7", fontWeight: "700", fontSize: "1.15em" },
  { tag: [t.heading3, t.heading4, t.heading5, t.heading6], color: "#f5f5f7", fontWeight: "700" },
  { tag: t.strong, fontWeight: "700" },
  { tag: t.emphasis, fontStyle: "italic" },
  { tag: t.strikethrough, textDecoration: "line-through" },
  { tag: [t.link, t.url], color: "#5ca8ff", textDecoration: "underline" },
  { tag: t.monospace, color: "#fc6a5d" },
  { tag: t.quote, color: "#a1a1a6" },
  { tag: [t.processingInstruction, t.contentSeparator], color: "#7c7c82" },
]);

/** ‹ › between daily pages that exist; no calendar, no gaps shown. */
function DailyNav({ path, open }: { path: string; open(path: string): void }) {
  const [near, setNear] = useState<{ prev: string | null; next: string | null }>({ prev: null, next: null });
  useEffect(() => {
    let live = true;
    void api.listNotes().then((notes) => {
      const paths = notes.map((n) => n.path);
      if (live) setNear({ prev: adjacentDaily(paths, path, -1), next: adjacentDaily(paths, path, 1) });
    });
    return () => {
      live = false;
    };
  }, [path]);
  const day = isDailyPath(path)!;
  const label = new Date(`${day}T00:00`).toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" });
  return (
    <div className="daily-nav">
      <button aria-label="Previous daily page" disabled={!near.prev} onClick={() => near.prev && open(near.prev)}>
        ‹
      </button>
      <span>{label}</span>
      <button aria-label="Next daily page" disabled={!near.next} onClick={() => near.next && open(near.next)}>
        ›
      </button>
    </div>
  );
}

function jumpToLine(view: EditorView, line: number): void {
  const l = view.state.doc.line(Math.min(Math.max(line, 1), view.state.doc.lines));
  view.dispatch({ selection: { anchor: l.from }, scrollIntoView: true });
  view.focus();
}

export function EditorPane(props: IDockviewPanelProps<EditorParams>) {
  const params = props.params;
  const path = params.path;
  const host = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const lastSaved = useRef("");
  const dirtyRef = useRef(false);
  const diskChangedRef = useRef(false);
  const [dirty, setDirty] = useState(false);
  const [diskChanged, setDiskChanged] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const markDirty = (v: boolean) => {
    dirtyRef.current = v;
    setDirty(v);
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
    let disposed = false;
    // Notes save themselves when typing pauses; code files wait for ⌘S. A reload from disk
    // clears `dirty`, so it does not save. The "Changed on disk" banner blocks every save.
    const auto = isMarkdownPath(path) ? autosave(() => dirtyRef.current && void save()) : null;

    void (async () => {
      try {
        // A missing file (today's page before the first capture) opens empty; the first save creates it.
        const text = await api.readText(path).catch((e: unknown) => {
          if (e === "NotFound") return "";
          throw e;
        });
        if (disposed) return;
        lastSaved.current = text;
        const language = new Compartment();
        view = new EditorView({
          state: EditorState.create({
            doc: text,
            extensions: [
              basicSetup,
              editorTheme,
              syntaxHighlighting(darkHighlight),
              language.of([]),
              isMarkdownPath(path) ? [notesMarkdown(), slashExtension(), livePreview(), attachments(path)] : [],
              isMarkdownPath(path)
                ? linkExtensions({
                    openNote: (p) => openPane(workspaceOf(props.api.id) ?? "notes", { kind: "editor", path: p }),
                    openTag: (tag) =>
                      openPane(workspaceOf(props.api.id) ?? "notes", { kind: "timeline", subject: `#${tag}` }),
                  })
                : [],
              keymap.of([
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
                if (u.docChanged) {
                  markDirty(true);
                  auto?.changed();
                }
              }),
            ],
          }),
          parent: el,
        });
        viewRef.current = view;
        if (params.line !== undefined) jumpToLine(view, params.line);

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
      auto?.cancel();
      off?.();
      viewRef.current = null;
      view?.destroy();
    };
    // One editor per panel; `line` changes are handled by the effect below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, save]);

  useEffect(() => {
    if (params.line !== undefined && viewRef.current) {
      jumpToLine(viewRef.current, params.line);
    }
  }, [params.line]);

  useEffect(() => {
    props.api.setTitle(`${basename(path)}${dirty ? " ●" : ""}`);
    setPanelDirty(props.api.id, dirty);
  }, [dirty, path, props.api]);

  useEffect(() => () => setPanelDirty(props.api.id, false), [props.api]);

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
    <div className="editor-pane">
      {isDailyPath(path) && (
        <DailyNav path={path} open={(p) => openPane(workspaceOf(props.api.id) ?? "notes", { kind: "editor", path: p })} />
      )}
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
      <Connections
        path={path}
        onOpen={(h) => openPane(workspaceOf(props.api.id) ?? "notes", { kind: "editor", path: h.path, line: h.line })}
        onShowMap={() => openPane(workspaceOf(props.api.id) ?? "notes", { kind: "graph", focus: path }, "right")}
      />
    </div>
  );
}
