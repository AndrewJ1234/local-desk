import { useState } from "react";
import { FileSearch } from "./FileSearch";
import { TextSearch } from "./TextSearch";
import { CodeSearch } from "./CodeSearch";
import { openHit } from "./openHit";
import type { Hit } from "../lib/api";

const LABELS = { files: "Files", text: "Text", code: "Code" } as const;

export type SearchMode = "files" | "text" | "code";

/** The sidebar's Search panel: file names, the text of notes and captures, or the text of code. */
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
          {(["files", "text", "code"] as const).map((m) => (
            <button key={m} aria-pressed={props.mode === m} onClick={() => props.onMode(m)}>
              {LABELS[m]}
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
        ) : props.mode === "text" ? (
          <TextSearch onOpen={props.onOpenThought} onOpenSubject={props.onOpenSubject} />
        ) : (
          <CodeSearch
            onOpen={(h) =>
              void openHit({ path: h.path, rel: h.rel, base: h.base, root: "project" }, h.line).catch((e) =>
                setError(String(e)),
              )
            }
          />
        )}
      </div>
    </div>
  );
}
