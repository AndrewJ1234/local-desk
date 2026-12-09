import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { listen } from "@tauri-apps/api/event";
import * as api from "../../lib/api";
import { age } from "../../today/cards";
import { openPane } from "../../shell/panes";
import { applyView, cell, clampIndex, columns, DEFAULT_VIEW, folders, nextSort, nextUntitled, noteName, previewBlocks, rowTags, rowWords, statusValues, type View } from "./tableModel";
import "./table.css";

const ALL = "*all"; // sentinel for "All folders" ("" is the top level)
const PREVIEW_LINES = 12;
const WORDS_FMT = new Intl.NumberFormat();

const ICONS = {
  name: "M3 12l3-8 3 8M4.2 9h3.6M11 8.5c1.6-.8 3 0 3 1.2V12m0-1.6c-1.2-.6-3-.4-3 .7s1.8 1.3 3 .2",
  folder: "M2 4.5h4l1.5 1.5H14v6.5H2z",
  tags: "M3 5h10M3 8h10M3 11h6",
  words: "M6 2.5l-1.5 11M11.5 2.5L10 13.5M3 6h11M2.5 10h11",
  edited: "M8 2.5a5.5 5.5 0 100 11 5.5 5.5 0 000-11zM8 5v3l2 1.5",
  prop: "M3 4.5h10M3 8h10M3 11.5h10",
};
const Icon = ({ k }: { k: keyof typeof ICONS }) => (
  <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
    <path d={ICONS[k]} />
  </svg>
);
const dateText = (ms: number) => new Date(ms).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });

export function TablePane() {
  const [rows, setRows] = useState<api.TableRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<View>(DEFAULT_VIEW);
  const [selPath, setSelPath] = useState<string | null>(null);
  const [previewH, setPreviewH] = useState(260);
  const [linked, setLinked] = useState<string[] | null>(null);
  const body = useRef<HTMLTableSectionElement>(null);
  const root = useRef<HTMLDivElement>(null);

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
  const cur = sel >= 0 ? shown[sel] : undefined;
  const curPath = cur?.path;
  useEffect(() => {
    if (selPath === null && shown.length) setSelPath(shown[0].path);
  }, [selPath, shown]);
  useEffect(() => {
    setLinked(null);
    if (!curPath) return;
    let stale = false;
    api.noteConnections(curPath).then(
      (c) => !stale && setLinked([...new Set(c.links_in.map((h) => h.title))]),
      () => {}, // on error the Linked from row stays hidden
    );
    return () => {
      stale = true;
    };
  }, [curPath]);
  const set = (p: Partial<View>) => setView((v) => ({ ...v, ...p }));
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
  const startDrag = (e: React.MouseEvent) => {
    e.preventDefault();
    const box = root.current?.getBoundingClientRect();
    if (!box) return;
    const onMove = (m: MouseEvent) => setPreviewH(Math.round(Math.max(120, Math.min(box.bottom - m.clientY, box.height * 0.7))));
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };
  const move = (i: number) => {
    const n = clampIndex(i, shown.length);
    setSelPath(shown[n]?.path ?? null);
    (body.current?.children[n] as HTMLElement | undefined)?.scrollIntoView({ block: "nearest" });
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.target instanceof HTMLInputElement && e.key !== "ArrowDown" && e.key !== "ArrowUp" && e.key !== "Enter") return;
    if (e.target instanceof HTMLSelectElement || e.target instanceof HTMLButtonElement) return;
    if (e.key === "ArrowDown") move(sel + 1);
    else if (e.key === "ArrowUp") move(sel < 0 ? 0 : sel - 1);
    else if (e.key === "Enter" && shown[sel]) open(shown[sel]);
    else return;
    e.preventDefault();
  };

  const head = (key: string, label: string, icon: keyof typeof ICONS, cls = "") => {
    const on = view.sort.key === key;
    return (
      <th key={key} className={`${cls} ${on ? "sorted" : ""}`} onClick={() => setView((v) => ({ ...v, sort: nextSort(v.sort, key) }))}>
        <Icon k={icon} />
        {label}
        {on && <i>{view.sort.desc ? "↓" : "↑"}</i>}
      </th>
    );
  };
  const tagBadges = (r: api.TableRow): ReactNode => rowTags(r).map((t) => <span key={t} className="ntable-tag">{t}</span>);

  return (
    <div className="ntable" ref={root} tabIndex={-1} onKeyDown={onKeyDown}>
      <div className="ntable-head">
        <h1>Notes</h1>
        <p>Every note in your notes folder.</p>
      </div>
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
        <button className="ntable-new" onClick={() => void create()}>
          New
        </button>
      </div>
      {error && <div className="ntable-error">{error}</div>}
      <div className="ntable-scroll">
        <table>
          <thead>
            <tr>
              {head("name", "Name", "name")}
              {head("folder", "Folder", "folder", "w-folder")}
              {head("tags", "Tags", "tags", "w-tags")}
              {head("words", "Words", "words", "r w-words")}
              {cols.map((c) => head(c.key, c.label, "prop"))}
              {head("edited", "Edited", "edited", "w-edited")}
            </tr>
          </thead>
          <tbody ref={body}>
            {shown.map((r, i) => (
              <tr key={r.path} className={i === sel ? "sel" : undefined} onClick={() => setSelPath(r.path)} onDoubleClick={() => open(r)}>
                <td className="name">
                  <span className="pg">▤</span>
                  {noteName(r)}
                  <button className="ntable-open" onClick={(e) => (e.stopPropagation(), open(r))}>
                    OPEN
                  </button>
                </td>
                <td>{r.folder ? <span className="ntable-folder">{r.folder}</span> : <span className="ntable-folder">Top level</span>}</td>
                <td>{tagBadges(r)}</td>
                <td className="r">{WORDS_FMT.format(rowWords(r))}</td>
                {cols.map((c) => (
                  <td key={c.key}>{cell(r, c.key) || "—"}</td>
                ))}
                <td className="edited">{age(Math.floor(r.modified_ms / 1000), Date.now())}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="ntable-foot">
        <span>
          Count <b>{shown.length}</b>
        </span>
        <span>
          Sum <b>{WORDS_FMT.format(shown.reduce((n, r) => n + rowWords(r), 0))} words</b>
        </span>
      </div>
      <div className="ntable-split" onMouseDown={startDrag} role="separator" aria-label="Resize preview">
        <i />
      </div>
      <div className="ntable-prev" style={{ height: previewH }}>
        {cur ? (
          <div className="ntable-card">
            <div className="ntable-main">
              <div className="ntable-meta">{cur.rel}</div>
              <div className="ntable-title">{noteName(cur)}</div>
              <div className="ntable-body">
                {previewBlocks(cur.text, PREVIEW_LINES).map((b, i) =>
                  b.kind === "heading" ? (
                    <h4 key={i}>{b.text}</h4>
                  ) : b.kind === "bullet" ? (
                    <div key={i} className="bul">{b.text}</div>
                  ) : b.kind === "todo" ? (
                    <div key={i} className={b.done ? "todo dn" : "todo"}>
                      <span className="bx" />
                      <span>{b.text}</span>
                    </div>
                  ) : (
                    <p key={i}>{b.text}</p>
                  ),
                )}
              </div>
              <div className="ntable-fade" />
            </div>
            <div className="ntable-side">
              <div className="row">
                <span className="k">Folder</span>
                <span>
                  <span className="ntable-folder">{cur.folder || "Top level"}</span>
                </span>
              </div>
              <div className="row">
                <span className="k">Tags</span>
                <span>{rowTags(cur).length ? tagBadges(cur) : "—"}</span>
              </div>
              <div className="row">
                <span className="k">Words</span>
                <span>
                  {WORDS_FMT.format(rowWords(cur))} · {Math.max(1, Math.ceil(rowWords(cur) / 230))} min read
                </span>
              </div>
              <div className="row">
                <span className="k">Created</span>
                <span>{dateText(cur.created_ms)}</span>
              </div>
              {linked && linked.length > 0 && (
                <div className="row">
                  <span className="k">Linked from</span>
                  <span className="bl">{linked.join(", ")}</span>
                </div>
              )}
              <div className="btns">
                <button className="ntable-new" onClick={() => open(cur)}>
                  Open
                </button>
              </div>
              <div className="keys">
                <kbd>↑</kbd> <kbd>↓</kbd> next note · <kbd>↵</kbd> open
              </div>
            </div>
          </div>
        ) : (
          <div className="ntable-empty">No notes</div>
        )}
      </div>
    </div>
  );
}
