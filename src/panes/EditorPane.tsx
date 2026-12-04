import { useEffect, useState } from "react";
import type { IDockviewPanelProps } from "dockview-react";
import * as api from "../lib/api";
import { basename, openPane, setPanelDirty, workspaceOf, type PaneParams } from "../shell/panes";
import { NoteEditor } from "../notes/NoteEditor";
import { Connections } from "../notes/Connections";
import { adjacentDaily, isDailyPath } from "../notes/daily";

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
  const [dirty, setDirty] = useState(false);
  const ws = () => workspaceOf(props.api.id) ?? "notes";

  useEffect(() => {
    props.api.setTitle(`${basename(path)}${dirty ? " ●" : ""}`);
    setPanelDirty(props.api.id, dirty);
  }, [dirty, path, props.api]);

  useEffect(() => () => setPanelDirty(props.api.id, false), [props.api]);

  return (
    <div className="editor-pane">
      {isDailyPath(path) && <DailyNav path={path} open={(p) => openPane(ws(), { kind: "editor", path: p })} />}
      <NoteEditor
        path={path}
        line={props.params.line}
        onDirty={setDirty}
        onOpenNote={(p) => openPane(ws(), { kind: "editor", path: p })}
        onOpenTag={(tag) => openPane(ws(), { kind: "timeline", subject: `#${tag}` })}
      />
      <Connections
        path={path}
        onOpen={(h) => openPane(ws(), { kind: "editor", path: h.path, line: h.line })}
        onShowMap={() => openPane(ws(), { kind: "graph", focus: path }, "right")}
      />
    </div>
  );
}
