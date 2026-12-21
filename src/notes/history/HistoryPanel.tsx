import { useEffect, useRef, useState } from "react";
import * as api from "../../lib/api";
import { lineDiff, versionTime, whoLabel, type DiffLine } from "./lineDiff";

/** Quiet right-side list of a note's earlier versions, with the selected one previewed against the current text. */
export function HistoryPanel(props: { path: string; onClose(): void; flush(): Promise<boolean> }) {
  const { path, onClose, flush } = props;
  const [versions, setVersions] = useState<api.NoteVersion[] | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  const [diff, setDiff] = useState<DiffLine[]>([]);
  const [error, setError] = useState<string | null>(null);
  const root = useRef<HTMLElement>(null);

  const alive = useRef(true);
  useEffect(() => () => void (alive.current = false), []);

  const refresh = () => {
    setError(null);
    return api
      .historyList(path)
      .then((v) => {
        if (!alive.current) return;
        setVersions(v);
        setSel((s) => (s && v.some((x) => x.id === s) ? s : (v[0]?.id ?? null)));
      })
      .catch((e) => alive.current && setError(`Could not load history: ${api.errorText(e)}`));
  };

  // The panel is keyed by path, so a new note gets a fresh panel.
  useEffect(() => {
    void refresh();
    root.current?.focus();
  }, []);

  useEffect(() => {
    if (!sel) return setDiff([]);
    let live = true;
    setError(null);
    Promise.all([api.readText(path), api.historyRead(path, sel)])
      .then(([cur, old]) => live && setDiff(lineDiff(cur, old)))
      .catch((e) => live && setError(`Could not read version: ${api.errorText(e)}`));
    return () => {
      live = false;
    };
  }, [path, sel, versions]);

  const restore = async () => {
    if (!sel) return;
    try {
      // Save pending edits first so autosave cannot overwrite the restore; the clean editor then reloads from disk.
      if (!(await flush())) return setError("Could not restore: save your edits first.");
      await api.historyRestore(path, sel);
      await refresh();
    } catch (e) {
      setError(`Could not restore: ${api.errorText(e)}`);
    }
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    const i = versions?.findIndex((v) => v.id === sel) ?? -1;
    if (e.key === "Escape" || (e.metaKey && e.altKey && e.code === "KeyY")) onClose();
    else if (e.key === "ArrowDown" && versions && i < versions.length - 1) setSel(versions[i + 1].id);
    else if (e.key === "ArrowUp" && i > 0) setSel(versions![i - 1].id);
    else return;
    e.preventDefault();
  };

  return (
    <aside className="history" ref={root} tabIndex={-1} onKeyDown={onKeyDown} aria-label="History">
      <header className="history-head">
        <div className="history-title">History</div>
        <div className="history-sub">Each version is the note just before a change.</div>
      </header>
      {error && <div className="history-error">{error}</div>}
      {versions?.length === 0 && <div className="history-empty">No earlier versions yet.</div>}
      {!!versions?.length && (
        <>
          <ul className="history-list">
            {versions.map((v) => (
              <li key={v.id} className={v.id === sel ? "sel" : undefined} onClick={() => setSel(v.id)}>
                <span>{versionTime(v.at)}</span>
                <span className="history-who">{whoLabel(v.who)}</span>
              </li>
            ))}
          </ul>
          <div className="history-preview">
            {diff.map((l, i) => (
              <div key={i} className={`history-line ${l.kind}`}>
                {l.text || "\u00a0"}
              </div>
            ))}
          </div>
          <footer className="history-foot">
            <button onClick={() => void restore()}>Restore this version</button>
          </footer>
        </>
      )}
    </aside>
  );
}
