import { useState } from "react";
import { FileSearch } from "./FileSearch";
import { openHit } from "./openHit";

/** The sidebar's Search panel. */
export function SearchPanel() {
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="sidebar-panel">
      <div className="sidebar-header">
        <span>Search</span>
      </div>
      {error && (
        <div className="sidebar-error" onClick={() => setError(null)}>
          {error}
        </div>
      )}
      <div className="palette search-panel">
        <FileSearch onOpen={(hit) => void openHit(hit).catch((e) => setError(String(e)))} />
      </div>
    </div>
  );
}
