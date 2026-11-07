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
import { basename, setPanelDirty, type PaneParams } from "../shell/panes";

type EditorParams = Extract<PaneParams, { kind: "editor" }>;

/** Editor chrome in the warm palette; mirrors the :root tokens in styles.css. */
const editorTheme = EditorView.theme(
  {
    "&": { color: "#e8e1d4", backgroundColor: "#1a1917" },
    ".cm-content": { caretColor: "#e2a755" },
    ".cm-cursor, .cm-dropCursor": { borderLeftColor: "#e2a755", borderLeftWidth: "2px" },
    "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, ::selection":
      { backgroundColor: "#e2a75542" },
    ".cm-activeLine": { backgroundColor: "#e8e1d40a" },
    ".cm-gutters": { backgroundColor: "#1a1917", color: "#6b6458", border: "none", borderRight: "1px solid #34302a" },
    ".cm-activeLineGutter": { backgroundColor: "#e8e1d40a", color: "#a69d8e" },
    ".cm-lineNumbers .cm-gutterElement": { padding: "0 10px 0 12px" },
    ".cm-foldPlaceholder": { backgroundColor: "#2a2723", border: "1px solid #4a443b", color: "#a69d8e" },
    "&.cm-focused .cm-matchingBracket": { backgroundColor: "#e2a75533", outline: "1px solid #e2a75580" },
    ".cm-searchMatch": { backgroundColor: "#a3b66f33", outline: "1px solid #a3b66f80" },
    ".cm-searchMatch.cm-searchMatch-selected": { backgroundColor: "#e2a75547" },
    ".cm-selectionMatch": { backgroundColor: "#e8e1d414" },
    ".cm-panels": { backgroundColor: "#211f1c", color: "#e8e1d4" },
    ".cm-panels.cm-panels-bottom": { borderTop: "1px solid #34302a" },
    ".cm-tooltip": { backgroundColor: "#2a2723", border: "1px solid #4a443b", color: "#e8e1d4" },
    ".cm-tooltip-autocomplete > ul > li[aria-selected]": { backgroundColor: "#34302a", color: "#e8e1d4" },
  },
  { dark: true },
);

// basicSetup's default style is tuned for light backgrounds. Recolour the same tags (its
// specs carry the Tag objects) by their original colour; anything unmapped keeps its style.
// ponytail: keyed on CodeMirror's default colours; add @lezer/highlight to name tags directly.
const WARM: Record<string, string> = {
  "#404740": "#857d70", // meta
  "#708": "#d98a6c", // keyword
  "#219": "#d4a86a", // atom, bool, url
  "#164": "#c9b27c", // literal, number
  "#a11": "#a8b67c", // string
  "#e40": "#84b3a6", // regexp, escape
  "#00f": "#ecd9b8", // variable definition
  "#30a": "#d6cdbd", // local variable
  "#085": "#8fb5a6", // type, namespace
  "#167": "#8fb5a6", // class
  "#256": "#c49a8e", // special variable, macro
  "#00c": "#a9bccb", // property definition
  "#940": "#857d70", // comment
  "#f00": "#eba59b", // invalid
};
const warmHighlight = HighlightStyle.define(
  defaultHighlightStyle.specs.map((spec) => {
    const color = typeof spec.color === "string" ? WARM[spec.color] : undefined;
    const comment = spec.color === "#940";
    return { ...spec, ...(color && { color }), ...(comment && { fontStyle: "italic" }) };
  }),
);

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
        const text = await api.readText(path);
        if (disposed) return;
        lastSaved.current = text;
        const language = new Compartment();
        view = new EditorView({
          state: EditorState.create({
            doc: text,
            extensions: [
              basicSetup,
              editorTheme,
              syntaxHighlighting(warmHighlight),
              language.of([]),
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
      <div className="editor-host" ref={host} />
    </div>
  );
}
