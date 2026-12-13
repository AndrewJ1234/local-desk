import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { basename } from "../shell/panes";
import type { FolderAct } from "./menus";
import type { Folder, Page } from "./tabs";

type Props = {
  at: DOMRect;
  title: string;
  folders: Folder[];
  pages: Page[];
  notes?: string[];
  act(a: FolderAct): void;
  onClose(): void;
};

/**
 * Folders popover under its toolbar button, right edges lined up so it stays inside the window.
 * Folders open in place to list their pages (no submenus). Closes on a pick, Escape, or a click outside.
 */
export function FoldersPop({ at, title, folders, pages, notes = [], act, onClose }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState<Set<number>>(() => new Set(folders.length === 1 ? [folders[0].id] : []));
  useEffect(() => ref.current?.querySelector("button")?.focus(), []);

  const pick = (a: FolderAct) => {
    onClose();
    act(a);
  };
  const toggle = (id: number) =>
    setOpen((s) => {
      const n = new Set(s);
      if (!n.delete(id)) n.add(id);
      return n;
    });

  return createPortal(
    <div className="pop-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={ref}
        className="pop-menu fpop"
        role="dialog"
        aria-label={title}
        style={{ top: at.bottom + 4, right: window.innerWidth - at.right }}
        onKeyDown={(e) => e.key === "Escape" && onClose()}
      >
        <div className="fpop-head">{title}</div>
        {folders.length === 0 && notes.length === 0 && <p className="fpop-empty">No folders yet. Press ⌘S on a page.</p>}
        {folders.map((f) => {
          const mine = pages.filter((p) => p.folder === f.id);
          const isOpen = open.has(f.id);
          return (
            <div key={f.id}>
              <button className="fpop-row" aria-expanded={isOpen} onClick={() => toggle(f.id)}>
                <svg className={isOpen ? "fpop-chev open" : "fpop-chev"} viewBox="0 0 16 16" aria-hidden="true"><path d="M6 4l4 4-4 4" /></svg>
                <span className="fpop-name">{f.name}</span>
                <span className="fpop-count">{mine.length}</span>
              </button>
              {isOpen && (mine.length === 0 ? <p className="fpop-empty fpop-in">No pages</p> : (
                <>
                  {mine.map((p) => (
                    <button key={p.id} className="fpop-page" title={p.url} onClick={() => pick({ kind: "open", url: p.url })}>
                      {p.title || p.url}
                    </button>
                  ))}
                  <button className="fpop-page fpop-all" onClick={() => pick({ kind: "open-all", folder: f.id })}>Open All in Tabs</button>
                </>
              ))}
            </div>
          );
        })}
        {notes.length > 0 && (
          <>
            <div className="fpop-head fpop-sep">Notes</div>
            {notes.map((path) => (
              <button key={path} className="fpop-row" onClick={() => pick({ kind: "note", path })}>
                <span className="fpop-name">{basename(path).replace(/\.md$/, "")}</span>
                <span className="fpop-count">Open Beside</span>
              </button>
            ))}
          </>
        )}
        <div className="fpop-foot">⌘S saves this page</div>
      </div>
    </div>,
    document.body,
  );
}
