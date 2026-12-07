import { markdown } from "@codemirror/lang-markdown";
import { ensureSyntaxTree } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { describe, expect, it } from "vitest";
import { previewSpecs, toggleTask } from "./livePreview";

function specs(doc: string, cursor: number) {
  const state = EditorState.create({ doc, selection: { anchor: cursor }, extensions: [markdown()] });
  ensureSyntaxTree(state, state.doc.length, 5000);
  return previewSpecs(state, 0, state.doc.length);
}

describe("toggleTask", () => {
  it("toggles both ways", () => {
    expect(toggleTask("- [ ] x")).toBe("- [x] x");
    expect(toggleTask("- [x] x")).toBe("- [ ] x");
    expect(toggleTask("- [X] x")).toBe("- [ ] x");
    expect(toggleTask("* [ ] x")).toBe("* [x] x");
    expect(toggleTask("  - [ ] x")).toBe("  - [x] x");
  });
  it("leaves other lines alone", () => {
    expect(toggleTask("- x")).toBe("- x");
    expect(toggleTask("text [ ]")).toBe("text [ ]");
  });
});

describe("previewSpecs", () => {
  const doc = "plain\n## Title\nmore";
  it("sizes a heading and hides its marks off the cursor line", () => {
    const s = specs(doc, 0);
    expect(s).toContainEqual({ kind: "line", at: 6, cls: "cm-h2" });
    expect(s).toContainEqual({ kind: "hide", from: 6, to: 9 });
  });
  it("shows raw marks on the cursor line but keeps the size", () => {
    const s = specs(doc, 10);
    expect(s).toContainEqual({ kind: "line", at: 6, cls: "cm-h2" });
    expect(s.some((x) => x.kind === "hide")).toBe(false);
  });
  it("hides marks on the cursor line when the editor has no focus", () => {
    const state = EditorState.create({ doc, selection: { anchor: 10 }, extensions: [markdown()] });
    ensureSyntaxTree(state, state.doc.length, 5000);
    expect(previewSpecs(state, 0, state.doc.length, false)).toContainEqual({ kind: "hide", from: 6, to: 9 });
  });
  it("turns a done task into a checkbox", () => {
    const s = specs("- [x] done\nother", 12);
    expect(s).toContainEqual({ kind: "checkbox", from: 0, to: 5, done: true });
    expect(s).toContainEqual({ kind: "line", at: 0, cls: "cm-task-done" });
  });
  it("hides link brackets and url", () => {
    const s = specs("a\n[text](https://x.y)", 0);
    expect(s).toContainEqual({ kind: "hide", from: 2, to: 3 });
    expect(s).toContainEqual({ kind: "hide", from: 7, to: 21 });
  });
  it("hides bold marks", () => {
    const s = specs("a\n**bold**", 0);
    expect(s).toContainEqual({ kind: "hide", from: 2, to: 4 });
    expect(s).toContainEqual({ kind: "hide", from: 8, to: 10 });
  });
  it("returns nothing when the tree is empty", () => {
    const state = EditorState.create({ doc: "## x" });
    expect(previewSpecs(state, 0, 4)).toEqual([]);
  });
});

describe("previewSpecs edge cases", () => {
  it("never hides across a line break (link URL on the next line)", () => {
    const doc = "x\n[a](\nhttp://x.y)\n\nend";
    const line = (pos: number) => doc.slice(0, pos).split("\n").length;
    for (const s of specs(doc, doc.length)) {
      if (s.kind === "hide") expect(line(s.from)).toBe(line(s.to));
    }
  });

  it("keeps numbered list numbers visible", () => {
    expect(specs("1. one\n\nend", 10).filter((s) => s.kind === "hide")).toEqual([]);
  });
});

describe("bullets (Notion style)", () => {
  it("hides the dash even on the cursor's line, so only the dot shows", () => {
    const doc = "- finance";
    expect(specs(doc, doc.length)).toEqual([
      { kind: "line", at: 0, cls: "cm-bullet" },
      { kind: "hide", from: 0, to: 2 },
    ]);
  });
});
