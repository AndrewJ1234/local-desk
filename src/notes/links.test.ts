import { describe, expect, it } from "vitest";
import { findLinks, findTags, isMarkdownPath, resolveLink } from "./links";
import type { NoteMeta } from "../lib/api";

const targets = (t: string) => findLinks(t).map((l) => l.target);
const tagNames = (t: string) => findTags(t).map((x) => x.tag);
const note = (rel: string): NoteMeta => ({ path: `/n/${rel}`, rel, modified_ms: 0 });

describe("links and tags (same cases as src-tauri/src/index/parse.rs)", () => {
  it("links: basic, alias, code ignored", () => {
    const t = "see [[Project Review]] and [[a/B|shown]] `[[no]]`\n```\n[[no2]]\n```";
    expect(targets(t)).toEqual(["project review", "a/b"]);
  });

  it("tags follow the rules", () => {
    const t = "#Work #work/meetings x#no ## heading # h #9no &#38; `#code` #energy.";
    expect(tagNames(t)).toEqual(["work", "work/meetings", "energy"]);
  });

  it("a heading is not a tag", () => {
    expect(tagNames("# Title\n## Sub")).toEqual([]);
  });

  it("offsets point at the original text", () => {
    const t = "ab [[Sam]] #x";
    const [l] = findLinks(t);
    const [g] = findTags(t);
    expect(t.slice(l.from, l.to)).toBe("[[Sam]]");
    expect(t.slice(g.from, g.to)).toBe("#x");
  });

  it("non-ASCII tags", () => {
    expect(tagNames("#café #Ärger")).toEqual(["café", "ärger"]);
  });
});

describe("resolveLink", () => {
  const notes = [note("a/x.md"), note("x.md"), note("people/Sam Smith.md")];
  it("matches the stem without case", () => {
    expect(resolveLink("sam smith", notes)?.rel).toBe("people/Sam Smith.md");
  });
  it("matches folder/name", () => {
    expect(resolveLink("a/X", notes)?.rel).toBe("a/x.md");
  });
  it("shortest path wins", () => {
    expect(resolveLink("x", notes)?.rel).toBe("x.md");
  });
  it("unknown is undefined", () => {
    expect(resolveLink("nobody", notes)).toBeUndefined();
  });
});

describe("isMarkdownPath", () => {
  it("only Markdown files get links and tags", () => {
    expect(isMarkdownPath("/n/Idea.md")).toBe(true);
    expect(isMarkdownPath("/n/README.MD")).toBe(true);
    expect(isMarkdownPath("/p/main.c")).toBe(false);
    expect(isMarkdownPath("/p/notes.md.bak")).toBe(false);
  });
});
