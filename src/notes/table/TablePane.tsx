import { useEffect, useMemo, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import * as api from "../../lib/api";
import { age } from "../../today/cards";
import { openPane } from "../../shell/panes";
import { applyView, cell, clampIndex, columns, DEFAULT_VIEW, folders, nextSort, noteName, statusValues, type View } from "./tableModel";
import "./table.css";

const ALL = "*all"; // sentinel for "All folders" ("" is the top level)

export function TablePane() {
  const [rows, setRows] = useState<api.TableRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<View>(DEFAULT_VIEW);
  const [selPath, setSelPath] = useState<string | null>(null);
  const body = useRef<HTMLTableSectionElement>(null);

  useEffect(() => {
    let disposed = false;
    const reload = () =>
      api.notesTable().then(
        (r) => {
          if (disposed) return;
          setRows(r);
          setError(null);
        },
        (e) => {
          if (!disposed) setError(api.errorText(e));
        },
      );
    void reload();
    const offs: Array<() => void> = [];
    void listen("fs://changed", () => void reload()).then((u) => (disposed ? u() : offs.push(u)));
    return () => {
      disposed = true;
      offs.forEach((f) => f());
    };
  }, []);

  const cols = useMemo(() => columns(rows), [rows]);
  const shown = useMemo(() => applyView(rows, cols, view), [rows, cols, view]);
  const statuses = useMemo(() => statusValues(rows), [rows]);
  const sel = shown.findIndex((r) => r.path === selPath); // -1 when nothing, or the note is filtered out
  const set = (p: Partial<View>) => setView((v) => ({ ...v, ...p }));
  const open = (r: api.TableRow) => openPane("notes", { kind: "editor", path: r.path });
  const move = (i: number) => {
    const n = clampIndex(i, shown.length);
    setSelPath(shown[n]?.path ?? null);
    (body.current?.children[n] as HTMLElement | undefined)?.scrollIntoView({ block: "nearest" });
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.target instanceof HTMLInputElement && e.key !== "ArrowDown" && e.key !== "ArrowUp" && e.key !== "Enter") return;
    if (e.target instanceof HTMLSelectElement) return;
    if (e.key === "ArrowDown") move(sel + 1);
    else if (e.key === "ArrowUp") move(sel < 0 ? 0 : sel - 1);
    else if (e.key === "Enter" && shown[sel]) open(shown[sel]);
    else return;
    e.preventDefault();
  };

  const head = (key: string, label: string) => {
    const on = view.sort.key === key;
    return (
      <th key={key} className={on ? "sorted" : undefined} onClick={() => setView((v) => ({ ...v, sort: nextSort(v.sort, key) }))}>
        {label}
        {on && (view.sort.desc ? " ↓" : " ↑")}
      </th>
    );
  };

  return (
    <div className="ntable" tabIndex={-1} onKeyDown={onKeyDown}>
      <div className="ntable-bar">
        <select aria-label="Folder" value={view.folder ?? ALL} onChange={(e) => set({ folder: e.target.value === ALL ? null : e.target.value })}>
          <option value={ALL}>All folders</option>
          {folders(rows).map((f) => (
            <option key={f} value={f}>
              {f === "" ? "(top level)" : f}
            </option>
          ))}
        </select>
        {statuses && (
          <select aria-label="Status" value={view.status ?? ""} onChange={(e) => set({ status: e.target.value || null })}>
            <option value="">Any</option>
            {statuses.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        )}
        <input placeholder="Filter…" value={view.text} onChange={(e) => set({ text: e.target.value })} />
        <span className="ntable-count">{shown.length === 1 ? "1 note" : `${shown.length} notes`}</span>
      </div>
      {error ? (
        <div className="ntable-error">{error}</div>
      ) : (
        <div className="ntable-scroll">
          <table>
            <thead>
              <tr>
                {head("name", "Name")}
                {cols.map((c) => head(c.key, c.label))}
                {head("edited", "Edited")}
              </tr>
            </thead>
            <tbody ref={body}>
              {shown.map((r, i) => (
                <tr key={r.path} className={i === sel ? "sel" : undefined} onClick={() => (setSelPath(r.path), open(r))}>
                  <td className="name">{noteName(r)}</td>
                  {cols.map((c) => (
                    <td key={c.key}>{cell(r, c.key) || "—"}</td>
                  ))}
                  <td className="edited">{age(Math.floor(r.modified_ms / 1000), Date.now())}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
