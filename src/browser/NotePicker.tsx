import { useEffect, useMemo, useState } from "react";
import { Command } from "cmdk";
import * as api from "../lib/api";
import { MAX_RESULTS, rankFiles } from "../search/rankFiles";

/** The opening of a note for the preview: front matter dropped, at most 4000 characters. */
export function previewText(text: string): string {
  const end = text.startsWith("---\n") ? text.indexOf("\n---", 3) : -1;
  return (end < 0 ? text : text.slice(end + 4)).trimStart().slice(0, 4000);
}

/** Every note, newest first, filtered by name as you type; the highlighted note shows on the right. */
export function NotePicker(props: { onOpen: (path: string) => void }) {
  const [notes, setNotes] = useState<api.FileHit[]>([]);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState("");
  const [preview, setPreview] = useState("");

  useEffect(() => {
    api
      .listNotes()
      .then((ns) =>
        [...ns]
          .sort((a, b) => b.modified_ms - a.modified_ms)
          .map((n) => ({ path: n.path, rel: n.rel, root: "notes" as const, base: "" })),
      )
      // `list_notes` fails on one unreadable folder; `list_files` skips it (no dates, so name order).
      .catch(() => api.listFiles([]).then((hs) => hs.filter((h) => h.root === "notes" && h.rel.endsWith(".md"))))
      .then(setNotes, () => setNotes([]));
  }, []);

  const results = useMemo(
    () => (query.trim() ? rankFiles(notes, query) : notes.slice(0, MAX_RESULTS)),
    [notes, query],
  );
  useEffect(() => setSelected(results[0]?.path ?? ""), [results]);

  useEffect(() => {
    if (!selected) return setPreview("");
    let stale = false;
    api
      .readText(selected)
      .then((t) => !stale && setPreview(previewText(t)))
      .catch(() => !stale && setPreview(""));
    return () => {
      stale = true;
    };
  }, [selected]);

  return (
    <Command label="Pick a note" shouldFilter={false} value={selected} onValueChange={setSelected}>
      <Command.Input autoFocus placeholder="Search notes…" value={query} onValueChange={setQuery} />
      <div className="note-pick-body">
        <Command.List>
          {results.length === 0 && <Command.Empty>{query.trim() ? "No matching notes" : "No notes yet"}</Command.Empty>}
          {results.map((h) => {
            const slash = h.rel.lastIndexOf("/");
            return (
              <Command.Item key={h.path} value={h.path} onSelect={() => props.onOpen(h.path)}>
                <span className="file-row" title={h.rel}>
                  <span className="file-name">{h.rel.slice(slash + 1).replace(/\.md$/, "")}</span>
                  <span className="file-dir">{slash >= 0 ? h.rel.slice(0, slash) : ""}</span>
                </span>
              </Command.Item>
            );
          })}
        </Command.List>
        <div className="note-pick-preview" aria-label="Preview">
          {preview || <span className="note-pick-empty">{selected ? "Empty note" : ""}</span>}
        </div>
      </div>
    </Command>
  );
}
