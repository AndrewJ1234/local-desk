import { useState } from "react";
import { FileSearch } from "./FileSearch";
import { TextSearch } from "./TextSearch";
import { openHit } from "./openHit";
import type { Hit } from "../lib/api";

export type SearchMode = "files" | "text";

/** The sidebar's Search panel: file names, or the text of notes and captures. */
export function SearchPanel(props: {
  mode: SearchMode;
  onMode(m: SearchMode): void;
  onOpenThought(hit: Hit): void;
  onOpenSubject(subject: string): void;
}) {
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="sidebar-panel">
      <div className="sidebar-header">
        <span>Search</span>
        <div className="segmented" role="group" aria-label="Search in">
          {(["files", "text"] as const).map((m) => (
            <button key={m} aria-pressed={props.mode === m} onClick={() => props.onMode(m)}>
              {m === "files" ? "Files" : "Text"}
            </button>
          ))}
        </div>
      </div>
      {error && (
        <div className="sidebar-error" onClick={() => setError(null)}>
          {error}
        </div>
      )}
      <div className="palette search-panel">
        {props.mode === "files" ? (
          <FileSearch onOpen={(hit) => void openHit(hit).catch((e) => setError(String(e)))} />
        ) : (
          <TextSearch onOpen={props.onOpenThought} onOpenSubject={props.onOpenSubject} />
        )}
      </div>
    </div>
  );
}
