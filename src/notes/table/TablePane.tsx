// Notes home: every note as a quiet table. Shown when Notes has no tab open (dock watermark) and
// as the "Notes" tab (⌘K "Notes: Home"). Views (filter, sort, columns) are saved in localStorage.
import { useEffect, useMemo, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import * as api from "../../lib/api";
import { age } from "../../today/cards";
import { openPane } from "../../shell/panes";
import { applyView, cell, clampIndex, columns, folders, nextSort, nextUntitled, noteName, parseViews, rowTags, rowWords, statusValues, VIEWS_KEY, type SavedView, type View } from "./tableModel";
import "./table.css";

const ALL = "*all"; // sentinel for "All folders" ("" is the top level)
const WORDS_FMT = new Intl.NumberFormat();
const BUILT_IN = [
  { key: "folder", label: "Folder" },
  { key: "tags", label: "Tags" },
  { key: "words", label: "Words" },
  { key: "edited", label: "Edited" },
];

function loadViews(): SavedView[] {
  try {
    return parseViews(localStorage.getItem(VIEWS_KEY));
  } catch {
    return parseViews(null);
  }
}

export function TablePane() {
  const [rows, setRows] = useState<api.TableRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [views, setViews] = useState<SavedView[]>(loadViews);
  const [active, setActive] = useState(0);
  const [naming, setNaming] = useState<string | null>(null); // "+ View" name field, null while closed
  const [menu, setMenu] = useState(false); // Columns menu
  const [selPath, setSelPath] = useState<string | null>(null);
  const body = useRef<HTMLTableSectionElement>(null);
  const filterRef = useRef<HTMLInputElement>(null);
  const view = views[active]?.view ?? views[0].view;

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

  useEffect(() => {
    try {
      localStorage.setItem(VIEWS_KEY, JSON.stringify(views));
    } catch {
      // private mode: views still work for this session
    }
  }, [views]);

  const cols = useMemo(() => columns(rows), [rows]);
  const shown = useMemo(() => applyView(rows, cols, view), [rows, cols, view]);
  const statuses = useMemo(() => statusValues(rows), [rows]);
  const sel = shown.findIndex((r) => r.path === selPath);
  const on = (key: string) => !view.hidden.includes(key);

  // Edits write through to the active view.
  const set = (p: Partial<View>) => setViews((vs) => vs.map((v, i) => (i === active ? { ...v, view: { ...v.view, ...p } } : v)));
  const toggle = (key: string) => set({ hidden: on(key) ? [...view.hidden, key] : view.hidden.filter((k) => k !== key) });
  const addView = () => {
    const name = (naming ?? "").trim();
    setNaming(null);
    if (!name || views.some((v) => v.name.toLowerCase() === name.toLowerCase())) return;
    setViews((vs) => [...vs, { name, view }]);
    setActive(views.length);
  };
  const removeView = (i: number) => {
    if (i === 0) return; // "All" stays
    setViews((vs) => vs.filter((_, j) => j !== i));
    setActive((a) => (a === i ? 0 : a > i ? a - 1 : a));
  };

  const open = (r: api.TableRow) => openPane("notes", { kind: "editor", path: r.path });
  const create = async () => {
    try {
      for (let skip = 0; ; skip++) {
        try {
          const path = await api.createNote(nextUntitled(rows, skip));
          openPane("notes", { kind: "editor", path });
          return;
        } catch (e) {
          if (skip > 50 || !/already exists/.test(api.errorText(e))) throw e;
        }
      }
    } catch (e) {
      setError(api.errorText(e));
    }
  };
  const move = (i: number) => {
    const n = clampIndex(i, shown.length);
    setSelPath(shown[n]?.path ?? null);
    (body.current?.children[n] as HTMLElement | undefined)?.scrollIntoView({ block: "nearest" });
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.target instanceof HTMLInputElement && e.key !== "ArrowDown" && e.key !== "ArrowUp" && e.key !== "Enter") return;
    if (e.target instanceof HTMLInputElement && e.key === "Enter" && e.target !== filterRef.current) return;
    if (e.target instanceof HTMLSelectElement || e.target instanceof HTMLButtonElement) return;
    if (e.key === "ArrowDown") move(sel + 1);
    else if (e.key === "ArrowUp") move(sel <= 0 ? 0 : sel - 1);
    else if (e.key === "Enter" && shown[sel]) open(shown[sel]);
    else return;
    e.preventDefault();
  };

  const head = (key: string, label: string, cls = "") => {
    const sorted = view.sort.key === key;
    return (
      <th key={key} className={`${cls} ${sorted ? "sorted" : ""}`} onClick={() => set({ sort: nextSort(view.sort, key) })}>
        {label}
        {sorted && <i>{view.sort.desc ? "↓" : "↑"}</i>}
      </th>
    );
  };

  return (
    <div className="ntable" tabIndex={-1} onKeyDown={onKeyDown}>
      <h1 className="ntable-title">
        Notes
        <span>
          {shown.length === 1 ? "1 note" : `${shown.length} notes`} · {WORDS_FMT.format(shown.reduce((n, r) => n + rowWords(r), 0))} words
        </span>
      </h1>
      <div className="ntable-bar">
        <div className="ntable-views">
          {views.map((v, i) => (
            <button
              key={v.name}
              className={i === active ? "on" : undefined}
              onClick={() => setActive(i)}
              onContextMenu={(e) => {
                e.preventDefault();
                removeView(i);
              }}
              title={i === 0 ? undefined : "Right-click to delete this view"}
            >
              {v.name}
            </button>
          ))}
          {naming === null ? (
            <button onClick={() => setNaming("")}>+ View</button>
          ) : (
            <input
              className="ntable-name"
              aria-label="View name"
              placeholder="View name"
              autoFocus
              value={naming}
              onChange={(e) => setNaming(e.target.value)}
              onBlur={addView}
              onKeyDown={(e) => {
                if (e.key === "Enter") addView();
                if (e.key === "Escape") setNaming(null);
              }}
            />
          )}
        </div>
        <div className="ntable-tools">
          <select aria-label="Folder" value={view.folder ?? ALL} onChange={(e) => set({ folder: e.target.value === ALL ? null : e.target.value })}>
            <option value={ALL}>All folders</option>
            {folders(rows).map((f) => (
              <option key={f} value={f}>
                {f === "" ? "Top level" : f}
              </option>
            ))}
          </select>
          {statuses && (
            <select aria-label="Status" value={view.status ?? ""} onChange={(e) => set({ status: e.target.value || null })}>
              <option value="">Any status</option>
              {statuses.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          )}
          <input ref={filterRef} className="ntable-filter" placeholder="Filter" value={view.text} onChange={(e) => set({ text: e.target.value })} />
          <span className="ntable-menu-wrap">
            <button onClick={() => setMenu((m) => !m)} aria-expanded={menu}>
              Columns
            </button>
            {menu && (
              <>
                <div className="ntable-scrim" onClick={() => setMenu(false)} />
                <div className="ntable-menu" role="menu">
                  {[...BUILT_IN, ...cols].map((c) => (
                    <button key={c.key} role="menuitemcheckbox" aria-checked={on(c.key)} onClick={() => toggle(c.key)}>
                      {c.label}
                      {on(c.key) && <span>✓</span>}
                    </button>
                  ))}
                </div>
              </>
            )}
          </span>
          <button onClick={() => void create()}>New</button>
        </div>
      </div>
      {error && <div className="ntable-error">{error}</div>}
      <div className="ntable-scroll">
        <table>
          <thead>
            <tr>
              {head("name", "Name")}
              {on("folder") && head("folder", "Folder")}
              {on("tags") && head("tags", "Tags")}
              {on("words") && head("words", "Words", "r")}
              {cols.filter((c) => on(c.key)).map((c) => head(c.key, c.label))}
              {on("edited") && head("edited", "Edited", "r")}
            </tr>
          </thead>
          <tbody ref={body}>
            {shown.map((r, i) => (
              <tr key={r.path} className={i === sel ? "sel" : undefined} onClick={() => open(r)}>
                <td className="name">{noteName(r)}</td>
                {on("folder") && <td>{r.folder}</td>}
                {on("tags") && <td className="tags">{rowTags(r).map((t) => `#${t}`).join(" ")}</td>}
                {on("words") && <td className="r">{WORDS_FMT.format(rowWords(r))}</td>}
                {cols
                  .filter((c) => on(c.key))
                  .map((c) => (
                    <td key={c.key}>{cell(r, c.key)}</td>
                  ))}
                {on("edited") && <td className="r">{age(Math.floor(r.modified_ms / 1000), Date.now())}</td>}
              </tr>
            ))}
          </tbody>
        </table>
        {!shown.length && !error && <div className="ntable-empty">{rows.length ? "No notes match" : "No notes yet"}</div>}
      </div>
    </div>
  );
}
