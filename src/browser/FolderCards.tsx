import { useState } from "react";
import type { CardTarget } from "./menus";
import type { Folder, Page } from "./tabs";

type Props = {
  space: string;
  folders: Folder[];
  pages: Page[];
  onOpen(url: string): void;
  onOpenAll(folder: number): void;
  onMenu(target: CardTarget): void;
  renaming: number | null;
  renameError: string | null;
  onRename(id: number, name: string): void;
  onCancelRename(): void;
};

/** Folder cards: shown in the page area of an empty tab (it has no webview, so the DOM is visible). */
export function FolderCards(p: Props) {
  if (p.folders.length === 0)
    return <p className="browser-note">No folders yet. Press ⌘S on a page to save it to one.</p>;
  return (
    <div className="cards">
      <h3>Folders in {p.space}</h3>
      <div className="cards-grid">
        {p.folders.map((f) => {
          const pages = p.pages.filter((x) => x.folder === f.id);
          return (
            <div className="card" key={f.id}>
              {p.renaming === f.id ? (
                <RenameBox
                  initial={f.name}
                  error={p.renameError}
                  onRename={(n) => p.onRename(f.id, n)}
                  onCancel={p.onCancelRename}
                />
              ) : (
                <div
                  className="card-name"
                  onContextMenu={(e) => {
                    e.preventDefault();
                    p.onMenu({ kind: "folder", id: f.id });
                  }}
                >
                  {f.name}
                  <span>{pages.length}</span>
                </div>
              )}
              {pages.slice(0, 4).map((pg) => (
                <button
                  key={pg.id}
                  className="card-page"
                  title={pg.url}
                  onClick={() => p.onOpen(pg.url)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    p.onMenu({ kind: "page", id: pg.id });
                  }}
                >
                  {pg.title || pg.url}
                </button>
              ))}
              {pages.length > 0 && (
                <button className="card-all" onClick={() => p.onOpenAll(f.id)}>
                  Open All in Tabs
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// Mounts with the folder's current name, so each rename starts from it.
function RenameBox(p: { initial: string; error: string | null; onRename(name: string): void; onCancel(): void }) {
  const [name, setName] = useState(p.initial);
  return (
    <div className="card-rename">
      <input
        autoFocus
        value={name}
        aria-label="Folder name"
        onChange={(e) => setName(e.target.value)}
        onFocus={(e) => e.currentTarget.select()}
        onKeyDown={(e) => {
          if (e.key === "Enter") p.onRename(name);
          else if (e.key === "Escape") p.onCancel();
        }}
      />
      {p.error && <p>{p.error}</p>}
    </div>
  );
}
