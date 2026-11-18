import { useEffect, useRef, useState } from "react";
import * as api from "../lib/api";
import { NoteEditor, type NoteEditorHandle } from "../notes/NoteEditor";
import { openPane, basename } from "../shell/panes";
import { shell } from "../shell/actions";
import { clampNoteWidth } from "./noteWidth";

/** The notes editor beside the page: a drag divider, a header with the note name, the editor. */
export function NoteBeside(props: {
  path: string;
  width: number;
  /** Live width while dragging (not saved). */
  onWidth: (px: number) => void;
  /** Width at the end of a drag (saved). */
  onWidthDone: (px: number) => void;
  onPick: () => void;
  onOpenNote: (path: string) => void;
  onReady: (h: NoteEditorHandle | null) => void;
}) {
  const drag = useRef<{ x: number; w: number; row: number } | null>(null);
  const last = useRef(props.width);
  const end = () => {
    if (drag.current) props.onWidthDone(last.current);
    drag.current = null;
  };
  // A missing note is not opened (the editor would create it): ask for another one.
  const [missing, setMissing] = useState(false);
  const pick = useRef(props.onPick);
  pick.current = props.onPick;
  useEffect(() => {
    let live = true;
    setMissing(false);
    api.readText(props.path).catch((e: unknown) => {
      if (live && e === "NotFound") {
        setMissing(true);
        pick.current();
      }
    });
    return () => {
      live = false;
    };
  }, [props.path]);
  const name = basename(props.path).replace(/\.md$/, "");

  return (
    <>
      <div
        className="note-divider"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { x: e.clientX, w: props.width, row: e.currentTarget.parentElement!.getBoundingClientRect().width };
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d) return;
          last.current = clampNoteWidth(d.w - (e.clientX - d.x), d.row);
          props.onWidth(last.current);
        }}
        onPointerUp={end}
        onPointerCancel={end}
        onLostPointerCapture={end}
      />
      <div className="note-beside" style={{ flexBasis: props.width }}>
        <div className="note-head">
          <button onClick={props.onPick} title="Choose another note">
            {name}
            <svg width="8" height="8" viewBox="0 0 16 16" aria-hidden="true">
              <path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="2" />
            </svg>
          </button>
        </div>
        <div className="editor-pane">
          {missing ? (
            <p className="browser-note">Note not found. Choose a note.</p>
          ) : (
          <NoteEditor
            key={props.path}
            path={props.path}
            onOpenNote={props.onOpenNote}
            onOpenTag={(tag) => {
              shell.switchWorkspace("notes");
              openPane("notes", { kind: "timeline", subject: `#${tag}` });
            }}
            onReady={props.onReady}
          />
          )}
        </div>
      </div>
    </>
  );
}
