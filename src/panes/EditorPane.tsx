import { useContext, useEffect, useRef, useState } from "react";
import type { IDockviewPanelProps } from "dockview-react";
import * as api from "../lib/api";
import { basename, openPane, setPanelDirty, workspaceOf, type PaneParams } from "../shell/panes";
import { NoteEditor, type NoteEditorHandle } from "../notes/NoteEditor";
import { TabRoot } from "../shell/tabRoot";
import { wordStats } from "../notes/wordCount";
import { setNoteStats } from "../shell/noteStats";
import { languageName, setEditorStatus, type EditorStatus } from "../code/editorStatus";
import { lspTarget } from "../code/lsp";
import { Connections } from "../notes/Connections";
import { HistoryPanel } from "../notes/history/HistoryPanel";
import { adjacentDaily, isDailyPath } from "../notes/daily";
import { isMarkdownPath } from "../notes/links";

type EditorParams = Extract<PaneParams, { kind: "editor" }>;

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

export function EditorPane(props: IDockviewPanelProps<EditorParams>) {
  const path = props.params.path;
  const root = useContext(TabRoot);
  const [dirty, setDirty] = useState(false);
  const [history, setHistory] = useState(false);
  const editor = useRef<NoteEditorHandle | null>(null);
  const main = useRef<HTMLDivElement>(null);
  useEffect(() => setHistory(false), [path]); // history closes whenever the pane shows another file
  const closeHistory = () => {
    setHistory(false);
    main.current?.querySelector<HTMLElement>(".cm-content")?.focus();
  };
  const ws = () => workspaceOf(props.api.id) ?? "notes";

  useEffect(() => {
    props.api.setTitle(`${basename(path)}${dirty ? " ●" : ""}`);
    setPanelDirty(props.api.id, dirty);
  }, [dirty, path, props.api]);

  useEffect(() => () => setPanelDirty(props.api.id, false), [props.api]);

  // Word count shows in the status bar only while this note is the active tab.
  const stats = useRef<ReturnType<typeof wordStats> | null>(null);
  const codeStatus = useRef<EditorStatus | null>(null);
  const publish = () => {
    const on = props.containerApi.activePanel?.id === props.api.id && ws() === "notes";
    setNoteStats(props.api.id, on && stats.current?.words ? stats.current : null);
    setEditorStatus(props.api.id, props.containerApi.activePanel?.id === props.api.id && ws() === "code" ? codeStatus.current : null);
  };
  const publishRef = useRef(publish);
  publishRef.current = publish;
  useEffect(() => {
    const sub = props.containerApi.onDidActivePanelChange(() => publishRef.current());
    return () => {
      sub.dispose();
      setNoteStats(props.api.id, null);
      setEditorStatus(props.api.id, null);
    };
  }, [props.api, props.containerApi]);

  return (
    <div className="editor-pane">
      {isDailyPath(path) && <DailyNav path={path} open={(p) => openPane(ws(), { kind: "editor", path: p })} />}
      <div className="editor-row">
        <div className="editor-main" ref={main}>
          <NoteEditor
            path={path}
            root={root}
            line={props.params.line}
            onDirty={setDirty}
            onText={(text) => {
              stats.current = wordStats(text);
              publish();
            }}
            onStatus={(s) => {
              const target = root ? lspTarget(path) : null;
              codeStatus.current = {
                ...s,
                lang: root && target ? { language: target.language, name: languageName(target.language, path), root } : null,
              };
              publish();
            }}
            onOpenNote={(p) => openPane(ws(), { kind: "editor", path: p })}
            onReady={(h) => (editor.current = h)}
            onToggleHistory={() => setHistory((h) => !h)}
            onOpenTag={(tag) => openPane(ws(), { kind: "timeline", subject: `#${tag}` })}
          />
          <Connections
            path={path}
            onOpen={(h) => openPane(ws(), { kind: "editor", path: h.path, line: h.line })}
            onShowMap={() => openPane(ws(), { kind: "graph", focus: path }, "right")}
          />
        </div>
        {history && isMarkdownPath(path) && <HistoryPanel key={path} path={path} onClose={closeHistory} flush={async () => (await editor.current?.flush()) ?? true} />}
      </div>
    </div>
  );
}
