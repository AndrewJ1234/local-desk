import { useCallback, useEffect, useRef, useState } from "react";
import type { IDockviewPanelProps } from "dockview-react";
import { basicSetup } from "codemirror";
import { EditorView, keymap } from "@codemirror/view";
import { Compartment, EditorState } from "@codemirror/state";
import { LanguageDescription } from "@codemirror/language";
import { languages } from "@codemirror/language-data";
import { listen } from "@tauri-apps/api/event";
import * as api from "../lib/api";
import { basename, setPanelDirty, type PaneParams } from "../shell/panes";

type EditorParams = Extract<PaneParams, { kind: "editor" }>;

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
