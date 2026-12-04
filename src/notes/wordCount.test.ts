import { describe, expect, it } from "vitest";
import { wordStats } from "./wordCount";

const words = (md: string) => wordStats(md).words;

describe("wordStats", () => {
  it("empty note has no words", () => {
    expect(wordStats("")).toEqual({ words: 0, minutes: 0 });
    expect(wordStats("  \n\n ")).toEqual({ words: 0, minutes: 0 });
  });
  it("counts plain words", () => expect(words("one two  three\nfour")).toBe(4));
  it("ignores heading, list, checkbox markers", () => {
    expect(words("# Title here")).toBe(2);
    expect(words("- a\n* b\n+ c\n1. d\n2) e")).toBe(5);
    expect(words("- [ ] todo item\n- [x] done item")).toBe(4);
  });
  it("ignores emphasis markers", () => {
    expect(words("**bold** _it_ ~~gone~~ `code` ***both***")).toBe(5);
    expect(words("snake_case word")).toBe(2);
  });
  it("keeps link text, drops url", () => {
    expect(words("see [my cool link](https://example.com/a) now")).toBe(5);
    expect(words("![alt text](pic.png)")).toBe(2);
  });
  it("counts wiki link inner words", () => {
    expect(words("go [[Project Plan]] now")).toBe(4);
    expect(words("[[Project Plan|the plan]]")).toBe(2);
  });
  it("skips code fence lines, rules and quote markers", () => {
    expect(words("```ts\nlet x\n```")).toBe(2);
    expect(words("a\n\n---\n\nb")).toBe(2);
    expect(words("> quoted words")).toBe(2);
  });
  it("skips leading frontmatter only", () => {
    expect(words("---\ntitle: x y z\ntags: a\n---\nbody here")).toBe(2);
    expect(words("text\n---\nnot front\n---")).toBe(3);
  });
  it("minutes = ceil(words/230), min 1", () => {
    expect(wordStats("hi").minutes).toBe(1);
    expect(wordStats("w ".repeat(230)).minutes).toBe(1);
    expect(wordStats("w ".repeat(231)).minutes).toBe(2);
    expect(wordStats("w ".repeat(1240))).toEqual({ words: 1240, minutes: 6 });
  });
});
