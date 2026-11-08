import { useCallback, useEffect, useRef, useState } from "react";
import type { IDockviewPanelProps } from "dockview-react";
import { basicSetup } from "codemirror";
import { EditorView, keymap } from "@codemirror/view";
import { Compartment, EditorState } from "@codemirror/state";
import {
  defaultHighlightStyle,
  HighlightStyle,
  LanguageDescription,
  syntaxHighlighting,
} from "@codemirror/language";
import { languages } from "@codemirror/language-data";
import { listen } from "@tauri-apps/api/event";
import * as api from "../lib/api";
import { basename, openPane, setPanelDirty, workspaceOf, type PaneParams } from "../shell/panes";
import { linkExtensions } from "../notes/editorLinks";
import { slashExtension } from "../notes/slashCommands";
import { livePreview } from "../notes/livePreview";
import { isMarkdownPath } from "../notes/links";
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

// basicSetup's default style is tuned for light backgrounds. Recolour the same tags (its
// specs carry the Tag objects) by their original colour; anything unmapped keeps its style.
// ponytail: keyed on CodeMirror's default colours; add @lezer/highlight to name tags directly.
const DARK: Record<string, string> = {
  "#404740": "#fd8f3f", // meta
  "#708": "#fc5fa3", // keyword
  "#219": "#fc5fa3", // atom, bool, url
  "#164": "#d0bf69", // literal, number
  "#a11": "#fc6a5d", // string
  "#e40": "#fd8f3f", // regexp, escape
  "#00f": "#41a1c0", // variable definition
  "#30a": "#dcdce0", // local variable
  "#085": "#5dd8ff", // type, namespace
  "#167": "#5dd8ff", // class
  "#256": "#fd8f3f", // special variable, macro
  "#00c": "#67b7a4", // property definition
  "#940": "#7f8c98", // comment
  "#f00": "#ff453a", // invalid
};
const darkHighlight = HighlightStyle.define(
  defaultHighlightStyle.specs.map((spec) => {
    const color = typeof spec.color === "string" ? DARK[spec.color] : undefined;
    const comment = spec.color === "#940";
    return { ...spec, ...(color && { color }), ...(comment && { fontStyle: "italic" }) };
  }),
);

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
      markDirty(false);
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

    void (async () => {
      try {
        // A missing file (today's page before the first capture) opens empty; ⌘S creates it.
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
              isMarkdownPath(path) ? [slashExtension(), livePreview()] : [],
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
                if (u.docChanged) markDirty(true);
              }),
            ],
          }),
          parent: el,
        });
        viewRef.current = view;
        if (params.line !== undefined) jumpToLine(view, params.line);

        const desc = LanguageDescription.matchFilename(languages, path);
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
