import type { NoteMeta } from "../lib/api";

// Twin of src-tauri/src/index/parse.rs: the editor and the index must agree on what a
// link or a tag is. Both are tested with the same cases.

export interface LinkSpan { from: number; to: number; target: string }
export interface TagSpan { from: number; to: number; tag: string }

/** Blanks fenced blocks and inline code spans with spaces; offsets stay the same. */
function stripCode(text: string): string {
  let fence: string | null = null;
  return text
    .split("\n")
    .map((line) => {
      const marker = ["```", "~~~"].find((m) => line.trimStart().startsWith(m));
      if (fence === null && marker) fence = marker;
      else if (fence !== null && marker === fence) fence = null;
      else if (fence === null) return stripSpans(line);
      return " ".repeat(line.length);
    })
    .join("\n");
}

function stripSpans(line: string): string {
  let out = "";
  let i = 0;
  while (i < line.length) {
    if (line[i] !== "`") {
      const next = line.indexOf("`", i);
      const end = next === -1 ? line.length : next;
      out += line.slice(i, end);
      i = end;
      continue;
    }
    let run = 0;
    while (line[i + run] === "`") run++;
    const ticks = "`".repeat(run);
    let j = i + run;
    let close = -1;
    while (j < line.length) {
      const at = line.indexOf(ticks, j);
      if (at === -1) break;
      let len = 0;
      while (line[at + len] === "`") len++;
      if (len === run) {
        close = at;
        break;
      }
      j = at + len;
    }
    if (close === -1) {
      out += ticks;
      i += run;
    } else {
      out += " ".repeat(close + run - i);
      i = close + run;
    }
  }
  return out;
}

export function findLinks(text: string): LinkSpan[] {
  const clean = stripCode(text);
  const out: LinkSpan[] = [];
  for (const m of clean.matchAll(/\[\[([^[\]\n]+?)\]\]/g)) {
    const target = m[1].split("|")[0].trim().toLowerCase();
    if (target) out.push({ from: m.index, to: m.index + m[0].length, target });
  }
  return out;
}

const TAG = /(?<![\p{L}\p{N}_/#&])#(\p{L}[\p{L}\p{N}_\-/]*)/gu;

export function findTags(text: string): TagSpan[] {
  return [...stripCode(text).matchAll(TAG)].map((m) => ({
    from: m.index,
    to: m.index + m[0].length,
    tag: m[1].toLowerCase(),
  }));
}

/** Obsidian's rule: `folder/name` or name, no case; several matches → shortest path wins. */
export function resolveLink(target: string, notes: NoteMeta[]): NoteMeta | undefined {
  const t = target.trim().toLowerCase();
  const key = (n: NoteMeta) => {
    const noExt = n.rel.replace(/\.md$/i, "").toLowerCase();
    return t.includes("/") ? noExt : noExt.split("/").pop();
  };
  return notes
    .filter((n) => key(n) === t)
    .sort((a, b) => a.rel.length - b.rel.length || a.rel.localeCompare(b.rel))[0];
}

/** Links and tags are a notes feature: code files (C's `#include`, …) do not get them. */
export function isMarkdownPath(path: string): boolean {
  return /\.md$/i.test(path);
}
