import { Fragment, useEffect, useRef, useState } from "react";
import { saveRows, type SaveRow } from "./folders";
import type { Folder, Page } from "./tabs";

interface Props {
  title: string;
  folders: Folder[];
  pages: Page[];
  /** Resolves to a plain error sentence (the box stays open) or null (saved; the box closes). */
  onSave: (to: { folder: number } | { name: string }, thought: string) => Promise<string | null>;
  /** The open note beside, when there is one: its row comes first. */
  note?: { path: string; name: string };
  /** Adds the page as a line to that note (the tab stays). Same result as `onSave`. */
  onSaveNote: (thought: string) => Promise<string | null>;
  onCancel: () => void;
}

const FOLDER = "M1.8 4.2c0-.8.6-1.4 1.4-1.4h3l1.5 1.6h5.1c.8 0 1.4.6 1.4 1.4v6c0 .8-.6 1.4-1.4 1.4H3.2c-.8 0-1.4-.6-1.4-1.4z";
const NOTE = "M4 2.5h5.5L12 5v8.5H4zM9.5 2.5V5H12M6 8h4M6 10.5h4";
const PLUS = "M8 3v10M3 8h10";

/** Save box under the address field: pick or create a folder, add a thought, ↩ saves. */
export function SaveBox({ title, folders, pages, onSave, note, onSaveNote, onCancel }: Props) {
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);
  const [thoughtStep, setThoughtStep] = useState(false);
  const [thought, setThought] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const dest = useRef<HTMLInputElement>(null);
  const th = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const rows = saveRows(folders, q, note);
  const at = Math.min(sel, Math.max(0, rows.length - 1));

  useEffect(() => (thoughtStep ? th : dest).current?.focus(), [thoughtStep]);
  useEffect(() => {
    const away = (e: MouseEvent) => {
      const t = e.target as Element;
      if (!box.current?.contains(t) && !t.closest(".browser-save")) onCancel();
    };
    document.addEventListener("mousedown", away);
    return () => document.removeEventListener("mousedown", away);
  });

  const save = async (r: SaveRow | undefined) => {
    if (!r || busy) return;
    setBusy(true);
    const err =
      r.kind === "note"
        ? await onSaveNote(thought.trim())
        : await onSave(r.kind === "folder" ? { folder: r.folder.id } : { name: r.name }, thought.trim());
    if (err !== null) {
      setError(err);
      setBusy(false);
    }
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "Tab") {
      e.preventDefault();
      setThoughtStep((s) => !s);
    } else if (e.key === "Enter") {
      e.preventDefault();
      void save(rows[at]);
    } else if (e.key === "Escape") onCancel();
    else if (e.key === "ArrowDown" && !thoughtStep) {
      e.preventDefault();
      setSel(Math.min(at + 1, rows.length - 1));
    } else if (e.key === "ArrowUp" && !thoughtStep) {
      e.preventDefault();
      setSel(Math.max(0, at - 1));
    }
  };

  return (
    <div className="save-box" ref={box}>
      <input
        ref={dest}
        value={q}
        placeholder={`Save “${title}” to…`}
        aria-label="Folder"
        spellCheck={false}
        onChange={(e) => {
          setQ(e.target.value);
          setSel(0);
          setError(null);
        }}
        onKeyDown={onKey}
      />
      {rows.map((r, i) => (
        <Fragment key={r.kind === "folder" ? r.folder.id : r.kind}>
          {r.kind === "note" && <div className="save-sec">Note beside</div>}
          {r.kind === "folder" && rows[i - 1]?.kind !== "folder" && <div className="save-sec">Folders</div>}
          <div className={`save-row${i === at ? " sel" : ""}`} onClick={() => void save(r)}>
            <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
              <path d={r.kind === "folder" ? FOLDER : r.kind === "note" ? NOTE : PLUS} fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            {r.kind === "folder" ? r.folder.name : r.kind === "new" ? `New folder “${r.name}”` : r.name}
            {r.kind === "folder" && <span className="save-k">{pages.filter((p) => p.folder === r.folder.id).length}</span>}
            {r.kind === "note" && <span className="save-k">keeps the tab</span>}
          </div>
        </Fragment>
      ))}
      <input
        ref={th}
        className="save-thought"
        value={thought}
        placeholder="Add a thought (optional)"
        aria-label="Thought"
        tabIndex={thoughtStep ? 0 : -1}
        onChange={(e) => setThought(e.target.value)}
        onFocus={() => setThoughtStep(true)}
        onKeyDown={onKey}
      />
      {error && <p className="space-error">{error}</p>}
      <div className="save-foot">
        <span>⇥ thought</span>
        <span>↩ save · esc cancel</span>
      </div>
    </div>
  );
}
