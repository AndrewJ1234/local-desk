import { useCallback, useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { Menu } from "@tauri-apps/api/menu";
import * as api from "../lib/api";
import { filterNotes, newNoteName, pinnedNotes, recentNotes } from "../lib/notesView";
import { Icon } from "../shell/Icon";
import { closeEditors, openPane } from "../shell/panes";

const PINNED_KEY = "pinnedNotes";

function loadPinned(): string[] {
  try {
    const raw = globalThis.localStorage.getItem(PINNED_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

function savePinned(pinned: string[]): void {
  globalThis.localStorage.setItem(PINNED_KEY, JSON.stringify(pinned));
}

export function NotesSidebar() {
  const [notes, setNotes] = useState<api.NoteMeta[]>([]);
  const [query, setQuery] = useState("");
  const [pinned, setPinned] = useState<string[]>(loadPinned);
  const [allOpen, setAllOpen] = useState(false);
  // The name field for a new note: null while closed.
  const [naming, setNaming] = useState<string | null>(null);
  const [error, setError] = useState("");

  const reload = useCallback(async () => {
    try {
      setNotes(await api.listNotes());
    } catch {
      setNotes([]);
    }
  }, []);

  useEffect(() => {
    void reload();
    const offs: Array<() => void> = [];
    let disposed = false;
    void listen("fs://changed", () => void reload()).then((u) => (disposed ? u() : offs.push(u)));
    return () => {
      disposed = true;
      offs.forEach((f) => f());
    };
  }, [reload]);

  const setPins = (next: string[]) => {
    setPinned(next);
    savePinned(next);
  };
  const togglePin = (path: string) =>
    setPins(pinned.includes(path) ? pinned.filter((p) => p !== path) : [...pinned, path]);

  const open = (path: string) => openPane("notes", { kind: "editor", path });

  const create = async () => {
    const name = newNoteName(naming ?? "");
    if (!name) return setNaming(null);
    try {
      const path = await api.createNote(name);
      setNaming(null);
      setError("");
      open(path);
    } catch (e) {
      setError(api.errorText(e));
    }
  };

  // Editors close first, so a pending auto-save cannot write the note back.
  const trash = async (path: string) => {
    closeEditors(path);
    try {
      await api.trashNote(path);
      setPins(pinned.filter((p) => p !== path));
      setError("");
    } catch (e) {
      setError(`Could not move to the Trash: ${api.errorText(e)}`);
    }
  };

  const share = async (path: string, x: number, y: number) => {
    try {
      await api.shareNote(path, x, y);
      setError("");
    } catch (e) {
      setError(`Could not share: ${api.errorText(e)}`);
    }
  };

  const showMenu = async (path: string, x: number, y: number) => {
    const menu = await Menu.new({
      items: [
        { text: pinned.includes(path) ? "Unpin" : "Pin", action: () => togglePin(path) },
        { text: "Share…", action: () => void share(path, x, y) },
        { item: "Separator" },
        { text: "Move to Trash", action: () => void trash(path) },
      ],
    });
    await menu.popup();
  };

  const visible = filterNotes(notes, query);
  const pinnedList = pinnedNotes(notes, pinned);
  const recent = recentNotes(visible, 10);

  const row = (n: api.NoteMeta) => (
    <div
      key={n.path}
      className="note-row"
      onClick={() => open(n.path)}
      onContextMenu={(e) => {
        e.preventDefault();
        void showMenu(n.path, e.clientX, e.clientY);
      }}
      title="Right-click to pin or move to the Trash"
    >
      <span className="note-rel">{n.rel}</span>
      {pinned.includes(n.path) && <span className="pin-mark">★</span>}
    </div>
  );

  return (
    <div className="sidebar-panel">
      <div className="sidebar-header">
        <span>Notes</span>
        <button
          className="icon-btn"
          aria-label="Open table"
          title="Open table"
          onClick={() => openPane("notes", { kind: "table" })}
        >
          <Icon name="table" />
        </button>
        <button
          className="icon-btn"
          aria-label="New note"
          title="New note"
          onClick={() => {
            setError("");
            setNaming("");
          }}
        >
          <Icon name="plus" />
        </button>
      </div>
      {naming !== null && (
        <input
          className="note-filter"
          aria-label="New note name"
          placeholder="New note name"
          autoFocus
          value={naming}
          onChange={(e) => {
            setNaming(e.target.value);
            setError("");
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") void create();
            if (e.key === "Escape") setNaming(null);
          }}
          onBlur={() => {
            if (!newNoteName(naming)) setNaming(null);
          }}
        />
      )}
      {error && <div className="sidebar-error">{error}</div>}
      <input
        className="note-filter"
        placeholder="Filter notes…"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      {pinnedList.length > 0 && (
        <div className="note-group">
          <div className="note-group-title">
            Pinned <span className="label-count">· {pinnedList.length}</span>
          </div>
          {pinnedList.map(row)}
        </div>
      )}
      <div className="note-group">
        <div className="note-group-title">
          Recent <span className="label-count">· {recent.length}</span>
        </div>
        {recent.length === 0 ? <div className="sidebar-empty">No notes yet.</div> : recent.map(row)}
      </div>
      <div className="note-group">
        <button className="note-group-title all-toggle" onClick={() => setAllOpen((v) => !v)}>
          {allOpen ? "▾" : "▸"} All files <span className="label-count">· {visible.length}</span>
        </button>
        {allOpen && visible.map(row)}
      </div>
    </div>
  );
}
