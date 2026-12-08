// Pure layout math for the Today mini day grid. Mirrors Rust CalEvent fields.
export type GridEvent = { id: string; start_ms: number; end_ms: number; all_day: boolean };
export interface Block { id: string; top: number; height: number; col: number; cols: number }
type Range = { startHour: number; endHour: number };

const MIN_MS = 15 * 60_000;

// Timed events as wall-clock hours (0..24) of `day`, clamped to it; out-of-day events dropped.
// Uses getHours so a DST-change day still puts 9am at 9.
function clipped(events: GridEvent[], day: Date) {
  const d0 = new Date(day.getFullYear(), day.getMonth(), day.getDate()).getTime();
  const d1 = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1).getTime();
  const hour = (ms: number) => {
    if (ms <= d0) return 0;
    if (ms >= d1) return 24;
    const d = new Date(ms);
    return d.getHours() + d.getMinutes() / 60;
  };
  return events
    .filter((e) => !e.all_day)
    .map((e) => ({ id: e.id, start: e.start_ms, end: Math.max(e.end_ms, e.start_ms + MIN_MS) }))
    .filter((e) => e.start < d1 && e.end > d0)
    .map((e) => ({ id: e.id, s: hour(e.start), e: hour(e.end) }));
}

function rangeOf(c: { s: number; e: number }[]): Range {
  return {
    startHour: Math.max(0, Math.min(8, ...c.map((x) => Math.floor(x.s)))),
    endHour: Math.min(24, Math.max(20, ...c.map((x) => Math.ceil(x.e)))),
  };
}

export function gridRange(events: GridEvent[], day: Date): Range {
  return rangeOf(clipped(events, day));
}

export function layout(events: GridEvent[], day: Date) {
  const c = clipped(events, day).sort((a, b) => a.s - b.s || a.e - b.e);
  const range = rangeOf(c);
  const span = range.endHour - range.startHour;
  const blocks: Block[] = [];
  // Greedy columns within each cluster of transitively overlapping events.
  let cluster: { id: string; s: number; e: number; col: number }[] = [];
  let colEnds: number[] = [];
  let clusterEnd = -Infinity;
  const flush = () => {
    for (const x of cluster) {
      blocks.push({ id: x.id, top: (x.s - range.startHour) / span, height: (x.e - x.s) / span, col: x.col, cols: colEnds.length });
    }
    cluster = [];
    colEnds = [];
  };
  for (const x of c) {
    if (x.s >= clusterEnd) flush();
    let col = colEnds.findIndex((end) => end <= x.s);
    if (col < 0) col = colEnds.length;
    colEnds[col] = x.e;
    cluster.push({ ...x, col });
    clusterEnd = Math.max(clusterEnd, x.e);
  }
  flush();
  return { allDay: events.filter((e) => e.all_day).map((e) => e.id), blocks, range };
}

export function nowOffset(now: Date, range: Range): number | null {
  const h = now.getHours() + now.getMinutes() / 60;
  return h < range.startHour || h >= range.endHour ? null : (h - range.startHour) / (range.endHour - range.startHour);
}
