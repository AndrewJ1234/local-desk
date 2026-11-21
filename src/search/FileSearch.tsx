import { useCallback, useEffect, useMemo, useState } from "react";
import { Command } from "cmdk";
import { listen } from "@tauri-apps/api/event";
import * as api from "../lib/api";
import { rankFiles } from "./rankFiles";
import { on } from "../lib/events";
import { shell } from "../shell/actions";
import { projectName } from "../code/projects";

/** Search box + results over every open project and notes file name. Rendered only while visible. */
export function FileSearch(props: { onOpen: (hit: api.FileHit) => void; filter?: (h: api.FileHit) => boolean }) {
  const [hits, setHits] = useState<api.FileHit[]>([]);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState("");

  const load = useCallback(async () => {
    try {
      setHits(await api.listFiles(shell.projects().list.map((p) => p.path)));
    } catch {
      setHits([]);
    }
  }, []);

  useEffect(() => {
    void load();
    const offs: Array<() => void> = [];
    let disposed = false;
    void listen("fs://changed", () => void load()).then((u) => (disposed ? u() : offs.push(u)));
    const offProject = on("project-changed", load);
    return () => {
      disposed = true;
      offs.forEach((f) => f());
      offProject();
    };
  }, [load]);

  const { filter } = props;
  const results = useMemo(() => rankFiles(filter ? hits.filter(filter) : hits, query), [hits, query, filter]);
  // We rank ourselves (cmdk's own filter is off), so keep the highlight on the best match.
  useEffect(() => setSelected(results[0]?.path ?? ""), [results]);

  return (
    <Command label="File search" shouldFilter={false} value={selected} onValueChange={setSelected}>
      <Command.Input
        autoFocus
        placeholder="Search files by name…"
        value={query}
        onValueChange={setQuery}
      />
      <Command.List>
        {query.trim() && results.length === 0 && <Command.Empty>No matching files</Command.Empty>}
        {results.map((h) => {
          const slash = h.rel.lastIndexOf("/");
          return (
            <Command.Item key={h.path} value={h.path} onSelect={() => props.onOpen(h)}>
              <span className="file-row" title={h.rel}>
                <span className="file-name">{h.rel.slice(slash + 1)}</span>
                <span className="file-dir">{slash >= 0 ? h.rel.slice(0, slash) : ""}</span>
                <span className="file-root">{h.root === "notes" ? "note" : projectName(h.base)}</span>
              </span>
            </Command.Item>
          );
        })}
      </Command.List>
    </Command>
  );
}
