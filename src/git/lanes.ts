import type { Commit } from "../lib/api";

/**
 * Segments drawn in one row's cell (dot at the vertical middle; lane 0 left, lane 1 right):
 * - up0/down0: lane-0 line from the top edge to the dot / dot to bottom edge
 *   (a straight pass-through when the dot is on lane 1 and lane 0 continues).
 * - up1/down1: same for lane 1 (a pass-through when the dot is on lane 0).
 * - in1: curve from the lane-1 bottom edge into this lane-0 merge dot.
 * - out1: curve from the lane-1 top edge into this lane-0 fork dot.
 */
export type Seg = "up0" | "down0" | "up1" | "down1" | "in1" | "out1";
export interface LaneRow {
  lane: 0 | 1;
  segs: Seg[];
  pushed: boolean;
  merge: boolean;
}

/** Lane 0 = HEAD's first-parent chain; every other commit shares lane 1. Commits are newest first. */
export function layout(commits: Commit[]): LaneRow[] {
  const main = new Set<string>();
  const byHash = new Map(commits.map((c) => [c.hash, c]));
  for (let c = commits[0]; c && !main.has(c.hash); c = byHash.get(c.parents[0])!) main.add(c.hash);

  const first = commits.findIndex((c) => main.has(c.hash));
  const last = commits.length - 1 - [...commits].reverse().findIndex((c) => main.has(c.hash));
  const wait = new Set<string>(); // hashes lane 1 is heading for (lane-1 parents or fork commits)

  return commits.map((c, i) => {
    const lane = main.has(c.hash) ? 0 : 1;
    const segs: Seg[] = [];
    const fromAbove = wait.has(c.hash);
    wait.delete(c.hash);
    const rest = wait.size > 0; // other lane-1 lines still running past this row
    const hasParent = c.parents.length > 0;

    if (lane === 0) {
      if (i > 0) segs.push("up0");
      if (hasParent) segs.push("down0");
      if (fromAbove) segs.push("out1");
      if (rest) segs.push("up1", "down1");
      const extra = c.parents.slice(1).filter((p) => !main.has(p));
      if (extra.length) segs.push("in1");
      extra.forEach((p) => wait.add(p));
    } else {
      if (first >= 0 && first < i) segs.push("up0");
      if (last > i) segs.push("down0");
      if (fromAbove || rest) segs.push("up1");
      if (hasParent || rest) segs.push("down1");
      c.parents.forEach((p) => wait.add(p));
    }
    return { lane, segs, pushed: c.pushed, merge: c.parents.length > 1 };
  });
}

const PREFIX = /^(feat|fix|refactor|test|docs|chore|perf|style|build|ci|revert)(\([^)]*\))?!?: /;
export const stripPrefix = (subject: string) => subject.replace(PREFIX, "");
