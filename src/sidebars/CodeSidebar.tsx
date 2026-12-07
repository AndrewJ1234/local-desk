import { useCallback, useEffect, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import * as api from "../lib/api";
import { openPane } from "../shell/panes";
import { openProjectFolder, shell } from "../shell/actions";
import { projectItems, type ProjectAct } from "../code/projectMenu";
import { PopMenu, type PopItem } from "../shell/PopMenu";
import { commandFor, runScript } from "../code/run";
import { projectName } from "../code/projects";
import { SPACE_COLORS } from "../browser/tabs";
import { isIgnored, loadIgnored, refreshTree, type IgnoredMap } from "./codeTree";
import { on } from "../lib/events";
import { Icon } from "../shell/Icon";
import { keyFor } from "../shell/appActions";
import { fileBadge } from "./fileBadge";
import { NO_MARKS, gitMarks, markClass, type GitMarks } from "./gitMarks";

function TreeRow(props: {
  entry: api.Entry;
  depth: number;
  children: Record<string, api.Entry[]>;
  ignored: IgnoredMap;
  marks: GitMarks;
  expanded: Set<string>;
  onToggle: (entry: api.Entry) => void;
  onOpen: (path: string) => void;
}) {
  const { entry, depth, children, ignored, marks, expanded, onToggle, onOpen } = props;
  const kids = children[entry.path];
  const badge = entry.is_dir ? null : fileBadge(entry.name);
  const kind = marks.files.get(entry.path);
  const inside = kind ? undefined : marks.dirs.get(entry.path);
  return (
    <div>
      <div
        className={isIgnored(ignored, entry.path) ? "tree-row ignored" : "tree-row"}
        style={{ paddingLeft: 8 + depth * 12 }}
        onClick={() => (entry.is_dir ? onToggle(entry) : onOpen(entry.path))}
      >
        {badge ? (
          <span className="tree-badge" style={{ color: badge.color }}>
            {badge.label}
          </span>
        ) : (
          <span className={expanded.has(entry.path) ? "tree-glyph open" : "tree-glyph"}>
            <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
              <path d="M3.5 1.5 7 5l-3.5 3.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </span>
        )}
        <span className={kind ? `tree-name ${markClass(kind)}` : "tree-name"}>{entry.name}</span>
        {kind && <span className={`tree-git ${markClass(kind)}`}>{kind}</span>}
        {inside && <span className={`tree-git-dot ${markClass(inside)}`} aria-label="Has changes" />}
      </div>
      {entry.is_dir &&
        expanded.has(entry.path) &&
        kids?.map((k) => (
          <TreeRow
            key={k.path}
            entry={k}
            depth={depth + 1}
            children={children}
            ignored={ignored}
            marks={marks}
            expanded={expanded}
            onToggle={onToggle}
            onOpen={onOpen}
          />
        ))}
    </div>
  );
}

export function CodeSidebar() {
  const [project, setProject] = useState<string | null>(null);
  const [children, setChildren] = useState<Record<string, api.Entry[]>>({});
  const [ignored, setIgnored] = useState<IgnoredMap>({});
  const [marks, setMarks] = useState<GitMarks>(NO_MARKS);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [, bump] = useState(0); // re-render after a color change (no event for it)
  const projectRef = useRef(project);
  projectRef.current = project;
  const expandedRef = useRef(expanded);
  expandedRef.current = expanded;
  // Only the newest ignored load may write the map; older ones are stale.
  const ignoredSeq = useRef(0);
  const refreshTimer = useRef<number | undefined>(undefined);
  // Only the newest git status load may write the marks.
  const marksSeq = useRef(0);
  const loadMarks = useCallback(async (root: string) => {
    const seq = ++marksSeq.current;
    const next = await api.gitChanges().then(
      (c) => gitMarks(c, root),
      () => NO_MARKS, // git missing: the Git panel says so; the tree just shows no marks
    );
    if (seq === marksSeq.current) setMarks(next);
  }, []);

  const loadRoot = useCallback(async (dir: string) => {
    try {
      const entries = await api.listDir(dir);
      setChildren({ [dir]: entries });
      setExpanded(new Set());
      setError(null);
      void loadMarks(dir);
      const seq = ++ignoredSeq.current;
      const sets = await loadIgnored([dir], api.gitIgnored);
      if (seq === ignoredSeq.current) setIgnored(sets);
    } catch (e) {
      setError(String(e));
    }
  }, [loadMarks]);

  const reload = useCallback(async () => {
    try {
      const settings = await api.getSettings();
      setProject(settings.project_dir);
      if (settings.project_dir) await loadRoot(settings.project_dir);
    } catch (e) {
      setError(String(e));
    }
  }, [loadRoot]);

  // A file change keeps the tree as it is: re-list the root and open folders only.
  const refresh = useCallback(async () => {
    const root = projectRef.current;
    if (!root) return;
    try {
      const { children: fresh, gone } = await refreshTree(root, expandedRef.current, api.listDir);
      // Collapsed folders drop their cached listing, so re-expanding lists them fresh.
      setChildren((prev) => {
        const next = { ...fresh };
        for (const d of expandedRef.current) if (!gone.includes(d)) next[d] ??= prev[d];
        return next;
      });
      if (gone.length) {
        setExpanded((prev) => new Set([...prev].filter((d) => !gone.includes(d))));
      }
      setError(null);
      void loadMarks(root);
      const open = [root, ...[...expandedRef.current].filter((d) => !gone.includes(d))];
      const seq = ++ignoredSeq.current;
      const sets = await loadIgnored(open, api.gitIgnored);
      if (seq !== ignoredSeq.current) return;
      // Folders opened during the await keep the set toggle gave them.
      setIgnored((prev) => {
        const next = { ...sets };
        for (const d of expandedRef.current) if (!gone.includes(d)) next[d] ??= prev[d];
        return next;
      });
    } catch (e) {
      setError(String(e));
    }
  }, [loadMarks]);

  useEffect(() => {
    void reload();
    const offs: Array<() => void> = [];
    let disposed = false;
    void listen("fs://changed", () => {
      window.clearTimeout(refreshTimer.current);
      refreshTimer.current = window.setTimeout(() => void refresh(), 500);
    }).then((u) => (disposed ? u() : offs.push(u)));
    const offProject = on("project-changed", reload);
    return () => {
      disposed = true;
      offs.forEach((f) => f());
      offProject();
      window.clearTimeout(refreshTimer.current);
    };
  }, [reload, refresh]);

  const toggle = async (entry: api.Entry) => {
    const next = new Set(expanded);
    if (next.has(entry.path)) {
      next.delete(entry.path);
      setExpanded(next);
      return;
    }
    next.add(entry.path);
    setExpanded(next);
    if (!children[entry.path]) {
      try {
        const entries = await api.listDir(entry.path);
        setChildren((prev) => ({ ...prev, [entry.path]: entries }));
        const sets = await loadIgnored([entry.path], api.gitIgnored, { ...ignored });
        if (sets[entry.path]) setIgnored((prev) => ({ ...prev, [entry.path]: sets[entry.path] }));
      } catch (e) {
        setError(String(e));
      }
    }
  };

  const openFile = async (path: string) => {
    try {
      await api.readText(path);
      openPane("code", { kind: "editor", path });
    } catch (e) {
      setError(String(e));
    }
  };

  const pickFolder = async () => {
    try {
      await openProjectFolder();
      await reload();
    } catch (e) {
      setError(String(e));
    }
  };

  const { list, active } = shell.projects();
  const current = list.find((p) => p.path === active);
  const [menuAt, setMenuAt] = useState<DOMRect | null>(null);
  const [runMenu, setRunMenu] = useState<{ at: DOMRect; items: PopItem[] } | null>(null);
  const onProjectAct = (a: ProjectAct) => {
    if (!current) return;
    if (a.kind === "switch") void shell.switchProject(a.path);
    else if (a.kind === "open") void pickFolder();
    else if (a.kind === "color") {
      shell.setProjectColor(current.path, a.color);
      bump((n) => n + 1);
    } else void shell.closeProject(current.path);
  };

  const onRunClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (!current) return;
    const at = e.currentTarget.getBoundingClientRect();
    const root = current.path;
    void api.runScripts(root).then((scripts) => {
      const items: PopItem[] = scripts.length
        ? scripts.map((s) => ({ label: commandFor(s), hint: s.dir || undefined, onSelect: () => runScript(root, s) }))
        : [{ label: "No scripts found", onSelect: () => {} }];
      setRunMenu({ at, items });
    });
  };

  return (
    <div className="sidebar-panel">
      <div className="sidebar-header">
        {current ? (
          <button
            className={menuAt ? "space-btn open" : "space-btn"}
            aria-label="Projects"
            aria-haspopup="menu"
            aria-expanded={menuAt !== null}
            onClick={(e) => setMenuAt(e.currentTarget.getBoundingClientRect())}
          >
            <span className="space-dot" style={{ background: SPACE_COLORS[current.color] }} />
            <span className="space-name">{projectName(current.path)}</span>
            <svg width="9" height="9" viewBox="0 0 16 16" aria-hidden="true">
              <path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        ) : (
          <span>Code</span>
        )}
        {menuAt && current && (
          <PopMenu at={menuAt} items={projectItems(list, current.path, onProjectAct)} onClose={() => setMenuAt(null)} />
        )}
        {current && (
          <button className="icon-btn" aria-label="Run" title={`Run… (${keyFor("run-last")} repeats)`} onClick={onRunClick}>
            <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
              <path d="M5 3.5v9l7-4.5z" fill="currentColor" />
            </svg>
          </button>
        )}
        {runMenu && (
          <PopMenu at={runMenu.at} items={runMenu.items} onClose={() => setRunMenu(null)} />
        )}
        <button className="icon-btn" aria-label="Open folder" title="Open folder…" onClick={() => void pickFolder()}>
          <Icon name="folder" />
        </button>
      </div>
      {error && (
        <div className="sidebar-error" onClick={() => setError(null)}>
          {error}
        </div>
      )}
      {!project ? (
        <div className="tree">
          <div className="tree-row tree-open" onClick={() => void pickFolder()}>
            <span className="tree-glyph">
              <Icon name="folder" size={12} />
            </span>
            Open a folder…
          </div>
        </div>
      ) : (
        <div className="tree">
          {(children[project] ?? []).map((e) => (
            <TreeRow
              key={e.path}
              entry={e}
              depth={0}
              children={children}
              ignored={ignored}
              marks={marks}
              expanded={expanded}
              onToggle={(entry) => void toggle(entry)}
              onOpen={(p) => void openFile(p)}
            />
          ))}
        </div>
      )}
    </div>
  );
}
