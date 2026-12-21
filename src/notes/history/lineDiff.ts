export interface DiffLine {
  text: string;
  /** "back" = only in the version (would return); "gone" = only in the current text (would go). */
  kind: "same" | "back" | "gone";
}

const lines = (s: string) => (s === "" ? [] : s.split("\n"));

/** Line diff of `current` against `version`, in reading order. */
export function lineDiff(current: string, version: string): DiffLine[] {
  const a = lines(current);
  const b = lines(version);
  // ponytail: O(n·m) LCS; switch to Myers if notes get huge
  const w = b.length + 1;
  const t = new Uint32Array((a.length + 1) * w);
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      t[i * w + j] = a[i] === b[j] ? t[(i + 1) * w + j + 1] + 1 : Math.max(t[(i + 1) * w + j], t[i * w + j + 1]);
  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) out.push({ text: a[i++], kind: "same" }), j++;
    else if (i < a.length && (j === b.length || t[(i + 1) * w + j] >= t[i * w + j + 1])) out.push({ text: a[i++], kind: "gone" });
    else out.push({ text: b[j++], kind: "back" });
  }
  return out;
}

const LABELS: Record<string, string> = { editor: "You", daily: "Capture", review: "Weekly Review", restore: "Restore" };
export const whoLabel = (tag: string) => LABELS[tag] ?? tag;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "2026-12-20T10:42:33" (local) → "Dec 20, 10:42". */
export function versionTime(at: string): string {
  const m = /^\d{4}-(\d\d)-(\d\d)T(\d\d:\d\d)/.exec(at);
  return m ? `${MONTHS[+m[1] - 1]} ${+m[2]}, ${m[3]}` : at;
}
