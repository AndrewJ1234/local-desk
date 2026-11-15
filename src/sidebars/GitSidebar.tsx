import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import * as api from "../lib/api";
import { layout, stripPrefix, type Seg } from "../git/lanes";

const LOG_LIMIT = 60;
const X = [7, 19];

/** Short age: "now", "25m", "3h", "2d". */
export function age(unixSec: number, nowMs: number): string {
  const s = Math.max(0, Math.floor(nowMs / 1000 - unixSec));
  if (s < 60) return "now";
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  return `${Math.floor(s / 86400)}d`;
}

const SEG_PATH: Record<Seg, string> = {
  up0: "M7 0V13",
  down0: "M7 13V26",
  up1: "M19 0V13",
  down1: "M19 13V26",
  in1: "M19 26C19 19 7 20 7 13",
  out1: "M19 0C19 7 7 6 7 13",
};

function LaneCell({ row }: { row: ReturnType<typeof layout>[number] }) {
  const x = X[row.lane];
  return (
    <svg className="git-lane" viewBox="0 0 30 26" width="30" height="26" aria-hidden="true">
      {row.segs.map((s) => (
        <path key={s} d={SEG_PATH[s]} className={s.endsWith("1") ? "git-line faint" : "git-line"} />
      ))}
      <circle
        cx={x}
        cy={13}
        r={4}
        className={`git-dot${row.lane === 1 ? " faint" : ""}${row.pushed ? "" : " hollow"}`}
      />
      {row.merge && <circle cx={x} cy={13} r={7} className={`git-ring${row.lane === 1 ? " faint" : ""}`} />}
    </svg>
  );
}

function PushBox({ s }: { s: api.GitStatus }) {
  if (!s.upstream) {
    return <div className="git-push"><span>Not on GitHub yet · {s.on_branch} commits on this branch</span></div>;
  }
  return (
    <div className="git-push">
      {s.ahead > 0 ? <strong>↑ {s.ahead} to push</strong> : <strong>Up to date</strong>}
      <span>→ {s.upstream}</span>
      {s.behind > 0 && <span>↓ {s.behind} behind</span>}
    </div>
  );
}

export function GitSidebar() {
  const [status, setStatus] = useState<api.GitStatus | null | undefined>(undefined);
  const [commits, setCommits] = useState<api.Commit[]>([]);
  const [error, setError] = useState<string | null>(null);
  const timer = useRef<number | undefined>(undefined);

  const load = useCallback(async () => {
    try {
      const st = await api.gitStatus();
      setCommits(st ? await api.gitLog(LOG_LIMIT) : []);
      setStatus(st);
      setError(null);
    } catch (e) {
      setError(String(e));
    }
  }, []);

  useEffect(() => {
    void load();
    let disposed = false;
    let off: (() => void) | undefined;
    void listen("fs://changed", () => {
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => void load(), 500);
    }).then((u) => (disposed ? u() : (off = u)));
    return () => {
      disposed = true;
      off?.();
      window.clearTimeout(timer.current);
    };
  }, [load]);

  const rows = useMemo(() => layout(commits), [commits]);
  const now = Date.now();

  return (
    <div className="sidebar-panel git-panel">
      <div className="sidebar-header">
        <span>Git</span>
        {status && <span className="git-branch">{status.branch ?? `detached at ${status.head.slice(0, 7)}`}</span>}
      </div>
      {error ? (
        <div className="sidebar-empty git-note">{error}</div>
      ) : status === null ? (
        <div className="sidebar-empty git-note">Not a git repository</div>
      ) : status ? (
        <>
          <PushBox s={status} />
          {status.worktrees.length > 1 && (
            <>
              <div className="git-label">WORKTREES</div>
              {status.worktrees.map((w) => (
                <div key={w.path} className={w.current ? "git-wt current" : "git-wt"} title={w.path}>
                  {w.branch ?? w.path.split("/").pop()}
                </div>
              ))}
            </>
          )}
          <div className="git-label">HISTORY</div>
          <div className="git-history">
            {commits.map((c, i) => (
              <div
                key={c.hash}
                className={rows[i].lane === 1 ? "git-row lane1" : "git-row"}
                title={`${c.subject} · ${c.hash.slice(0, 7)} · ${c.author} · ${new Date(c.time * 1000).toLocaleString()}`}
              >
                <LaneCell row={rows[i]} />
                <span className="git-subject">{stripPrefix(c.subject)}</span>
                <span className="git-age">{age(c.time, now)}</span>
              </div>
            ))}
          </div>
        </>
      ) : null}
    </div>
  );
}
