// Notes home: folders | notes of the selected folder grouped by date | the open note.
// Shown when Notes has no tab open (dock watermark) and as the "Notes" tab (⌘K "Notes: Home").
import { useEffect, useMemo, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import * as api from "../../lib/api";
import { openPane } from "../../shell/panes";
import { NoteEditor, type NoteEditorHandle } from "../NoteEditor";
import { nextUntitled, noteName } from "../table/tableModel";
import { filterRows, folderList, groupByDate, inFolder, snippet, topFolder } from "./homeModel";
import "./home.css";

const KEY = "notesHome";

function loadSaved(): { folder: string | null; path: string | null } {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    return { folder: typeof v.folder === "string" ? v.folder : null, path: typeof v.path === "string" ? v.path : null };
  } catch {
    return { folder: null, path: null };
  }
}

export function NotesHome() {
  const [rows, setRows] = useState<api.TableRow[]>([]);
  const [onDisk, setOnDisk] = useState<string[]>([]);
  const [folder, setFolder] = useState<string | null>(() => loadSaved().folder);
  const [selPath, setSelPath] = useState<string | null>(() => loadSaved().path);
  const [q, setQ] = useState("");
  const [naming, setNaming] = useState<string | null>(null); // "+" folder name field, null while closed
  const [error, setError] = useState<string | null>(null);
  const editor = useRef<NoteEditorHandle | null>(null);
  const filterRef = useRef<HTMLInputElement>(null);

  const latest = useRef(0); // only the newest reload may write: a slow older one must not undo a fresh note
  const reload = () => {
    const mine = ++latest.current;
    return Promise.all([api.notesTable(), api.listNotesFolders()]).then(
      ([r, f]) => {
        if (mine !== latest.current) return;
        setRows(r);
        setOnDisk(f);
        setError(null);
      },
      (e) => mine === latest.current && setError(api.errorText(e)),
    );
  };

  useEffect(() => {
    let disposed = false;
    void reload();
    const offs: Array<() => void> = [];
    void listen("fs://changed", () => void reload()).then((u) => (disposed ? u() : offs.push(u)));
    return () => {
      disposed = true;
      offs.forEach((f) => f());
      void editor.current?.flush(); // the pane closing must not drop the last second of typing
    };
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify({ folder, path: selPath }));
    } catch {
      // private mode: the selection still works for this session
    }
  }, [folder, selPath]);

  const folders = useMemo(() => folderList(rows, onDisk), [rows, onDisk]);
  const inScope = useMemo(() => inFolder(rows, folder), [rows, folder]);
  const groups = useMemo(() => groupByDate(filterRows(inScope, q), Date.now()), [inScope, q]);
  const flat = groups.flatMap((g) => g.rows);
  const selected = rows.find((r) => r.path === selPath) ?? null;

  // A note that no longer exists (trashed or renamed outside) is dropped from the selection.
  useEffect(() => {
    if (rows.length && selPath && !selected) setSelPath(null);
  }, [rows, selPath, selected]);

  const select = async (path: string | null) => {
    if (path === selPath) return;
    if (!(await (editor.current?.flush() ?? true))) return; // unsaved and could not be saved: stay
    setSelPath(path);
  };
  const pickFolder = (f: string | null) => {
    setFolder(f);
    setQ("");
  };

  const create = async () => {
    try {
      const where = folder ?? "";
      for (let skip = 0; ; skip++) {
        try {
          const name = nextUntitled(rows, skip, where);
          const path = where ? await api.createNoteInFolder(where, name) : await api.createNote(name);
          await reload();
          await select(path);
          return;
        } catch (e) {
          if (skip > 50 || !/already exists/.test(api.errorText(e))) throw e;
        }
      }
    } catch (e) {
      setError(api.errorText(e));
    }
  };

  const addFolder = async () => {
    const name = (naming ?? "").trim();
    setNaming(null);
    if (!name) return;
    try {
      await api.createNotesFolder(name);
      await reload();
      pickFolder(name);
    } catch (e) {
      setError(api.errorText(e));
    }
  };

  const move = (delta: number) => {
    const i = flat.findIndex((r) => r.path === selPath);
    const next = flat[Math.max(0, Math.min(i + delta, flat.length - 1))];
    if (next) void select(next.path);
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.metaKey && e.key === "n") void create();
    else if (e.metaKey && e.key === "f") filterRef.current?.focus();
    else if (e.target === filterRef.current && e.key === "ArrowDown") move(1);
    else if (e.target === filterRef.current && e.key === "ArrowUp") move(-1);
    else if (e.target === filterRef.current && e.key === "Escape") setQ("");
    else return;
    e.preventDefault();
  };

  const openNote = (path: string) => {
    const r = rows.find((x) => x.path === path);
    if (r && folder !== null && topFolder(r) !== folder) setFolder(topFolder(r) || null);
    void select(path);
  };

  return (
    <div className="nhome" tabIndex={-1} onKeyDown={onKeyDown}>
      <nav className="nhome-folders">
        <button className={folder === null ? "on" : undefined} onClick={() => pickFolder(null)}>
          All notes <span>{rows.length}</span>
        </button>
        <div className="nhome-head">
          Folders
          <button aria-label="New folder" title="New folder" onClick={() => setNaming("")}>
            +
          </button>
        </div>
        {folders.map((f) => (
          <button key={f.name} className={folder === f.name ? "on" : undefined} onClick={() => pickFolder(f.name)}>
            {f.name} <span>{f.count}</span>
          </button>
        ))}
        {naming !== null && (
          <input
            aria-label="Folder name"
            placeholder="Folder name"
            autoFocus
            value={naming}
            onChange={(e) => setNaming(e.target.value)}
            onBlur={() => void addFolder()}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.currentTarget.blur();
              if (e.key === "Escape") setNaming(null);
              e.stopPropagation();
            }}
          />
        )}
      </nav>
      <section className="nhome-list">
        <div className="nhome-bar">
          <b>{folder ?? "All notes"}</b>
          <button onClick={() => void create()} title="New note (⌘N)">
            New
          </button>
        </div>
        <input ref={filterRef} placeholder="Filter  ⌘F" aria-label="Filter notes" value={q} onChange={(e) => setQ(e.target.value)} />
        {error && <div className="nhome-error">{error}</div>}
        <div className="nhome-scroll">
          {groups.map((g) => (
            <div key={g.label}>
              <div className="nhome-head">{g.label}</div>
              {g.rows.map((r) => (
                <button key={r.path} className={r.path === selPath ? "note on" : "note"} onClick={() => void select(r.path)}>
                  <b>{noteName(r)}</b>
                  <em>{snippet(r)}</em>
                </button>
              ))}
            </div>
          ))}
          {!flat.length && !error && <div className="nhome-empty">{inScope.length ? "No notes match" : "No notes yet"}</div>}
        </div>
      </section>
      <section className="nhome-editor">
        {selected ? (
          <NoteEditor
            key={selected.path}
            path={selected.path}
            onReady={(h) => (editor.current = h)}
            onOpenNote={openNote}
            onOpenTag={(tag) => openPane("notes", { kind: "timeline", subject: `#${tag}` })}
          />
        ) : (
          <div className="nhome-empty">No note selected. ⌘N makes a new one.</div>
        )}
      </section>
    </div>
  );
}
