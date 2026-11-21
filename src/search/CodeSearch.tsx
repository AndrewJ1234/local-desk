import { useEffect, useState } from "react";
import { Command } from "cmdk";
import * as api from "../lib/api";
import { shell } from "../shell/actions";
import { projectName } from "../code/projects";

/** The line with the first case-insensitive match of `query` marked. */
function Line({ text, query }: { text: string; query: string }) {
  const i = text.toLowerCase().indexOf(query.trim().toLowerCase());
  if (i < 0) return <>{text}</>;
  const n = query.trim().length;
  return (
    <>
      {text.slice(0, i)}
      <mark>{text.slice(i, i + n)}</mark>
      {text.slice(i + n)}
    </>
  );
}

/** Hits grouped by file, in the order Rust returned them. */
export function byFile(hits: api.CodeHit[]): api.CodeHit[][] {
  const groups: api.CodeHit[][] = [];
  for (const h of hits) {
    const last = groups[groups.length - 1];
    if (last?.[0].path === h.path) last.push(h);
    else groups.push([h]);
  }
  return groups;
}

/** Search → Code: text inside the files of every open Code project. */
export function CodeSearch(props: { onOpen(hit: api.CodeHit): void }) {
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<api.CodeHit[]>([]);
  const [status, setStatus] = useState<"ok" | "busy" | "error">("ok");

  useEffect(() => {
    let live = true;
    if (query.trim().length < 2) {
      setHits([]);
      setStatus("ok");
      return;
    }
    const t = window.setTimeout(() => {
      setStatus("busy");
      api
        .searchCode(shell.projects().list.map((p) => p.path), query)
        .then((h) => live && (setHits(h), setStatus("ok")))
        .catch(() => live && (setHits([]), setStatus("error")));
    }, 200);
    return () => {
      live = false;
      window.clearTimeout(t);
    };
  }, [query]);

  const searched = query.trim().length >= 2;
  return (
    <Command label="Code search" shouldFilter={false}>
      <Command.Input autoFocus placeholder="Search text in code…" value={query} onValueChange={setQuery} />
      <Command.List>
        {status === "error" && <Command.Empty>Search is not available right now.</Command.Empty>}
        {status === "ok" && searched && hits.length === 0 && <Command.Empty>No matching lines</Command.Empty>}
        {byFile(hits).map((g) => {
          const { rel, base, path } = g[0];
          const slash = rel.lastIndexOf("/");
          return (
            <Command.Group
              key={path}
              heading={
                <span className="file-row" title={rel}>
                  <span className="file-name">{rel.slice(slash + 1)}</span>
                  <span className="file-dir">{slash >= 0 ? rel.slice(0, slash) : ""}</span>
                  <span className="file-root">{projectName(base)}</span>
                </span>
              }
            >
              {g.map((h) => (
                <Command.Item key={h.line} value={`${path}:${h.line}`} onSelect={() => props.onOpen(h)}>
                  <span className="code-line-no">{h.line}</span>
                  <span className="code-line">
                    <Line text={h.text} query={query} />
                  </span>
                </Command.Item>
              ))}
            </Command.Group>
          );
        })}
        {hits.length >= 300 && <div className="code-more">Showing the first 300 lines</div>}
      </Command.List>
    </Command>
  );
}
