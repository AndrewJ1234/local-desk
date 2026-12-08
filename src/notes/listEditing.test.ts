import { describe, expect, it } from "vitest";
import { EditorSelection, EditorState } from "@codemirror/state";
import { keymap } from "@codemirror/view";
import { ensureSyntaxTree } from "@codemirror/language";
import { deleteMarkupBackward } from "@codemirror/lang-markdown";
import { checkboxFrom, checkboxOnInput, continueList, indentList, notesMarkdown, outdentList } from "./listEditing";

/** The text after pressing Enter at the end of `doc` in a note. */
function enter(doc: string): string {
  let state = EditorState.create({ doc, extensions: notesMarkdown(), selection: EditorSelection.cursor(doc.length) });
  continueList({ state, dispatch: (tr) => (state = tr.state) });
  return state.doc.toString();
}

/** Runs `cmd` with the cursor at the end of `doc`; the new text, or null when the key is left alone. */
function press(cmd: typeof indentList, doc: string): string | null {
  let state = EditorState.create({ doc, extensions: notesMarkdown(), selection: EditorSelection.cursor(doc.length) });
  return cmd({ state, dispatch: (tr) => (state = tr.state) }) ? state.doc.toString() : null;
}

describe("Tab on list items", () => {
  it("Tab indents a bullet, a to-do or a numbered item", () => {
    expect(press(indentList, "- a\n- b")).toBe("- a\n  - b");
    expect(press(indentList, "- a\n  - b")).toBe("- a\n    - b");
    expect(press(indentList, "- [ ] task")).toBe("  - [ ] task");
    expect(press(indentList, "1. one")).toBe("  1. one");
  });

  it("Shift+Tab outdents it", () => {
    expect(press(outdentList, "- a\n  - b")).toBe("- a\n- b");
  });

  it("leaves Tab alone outside a list", () => {
    expect(press(indentList, "plain text")).toBeNull();
    expect(press(outdentList, "plain text")).toBeNull();
  });

  it("binds Tab and Shift-Tab", () => {
    const bindings = EditorState.create({ extensions: notesMarkdown() }).facet(keymap).flat();
    expect(bindings.some((b) => b.key === "Tab" && b.run === indentList)).toBe(true);
    expect(bindings.some((b) => b.key === "Shift-Tab" && b.run === outdentList)).toBe(true);
  });
});

describe("notesMarkdown", () => {
  it("binds Enter and Backspace to the Markdown list keys", () => {
    const bindings = EditorState.create({ extensions: notesMarkdown() }).facet(keymap).flat();
    expect(bindings.some((b) => b.key === "Enter" && b.run === continueList)).toBe(true);
    expect(bindings.some((b) => b.key === "Backspace" && b.run === deleteMarkupBackward)).toBe(true);
  });

  it("a dash under text never turns the text into a heading (Notion has no underline headings)", () => {
    const nodes = (doc: string) => {
      const state = EditorState.create({ doc, extensions: notesMarkdown() });
      const names: string[] = [];
      ensureSyntaxTree(state, doc.length, 5000)!.iterate({ enter: (n) => void names.push(n.name) });
      return names;
    };
    expect(nodes("some words\n-").join()).not.toMatch(/Heading/);
    expect(nodes("some words\n----")).toContain("HorizontalRule");
    expect(nodes("some words\n- item")).toContain("BulletList");
  });
});

describe("continueList", () => {
  it("continues a to-do and a bullet", () => {
    expect(enter("- [ ] milk")).toBe("- [ ] milk\n- [ ] ");
    expect(enter("- [x] milk")).toBe("- [x] milk\n- [ ] ");
    expect(enter("- milk")).toBe("- milk\n- ");
  });

  it("ends the list on an empty item", () => {
    expect(enter("- [ ] milk\n- [ ] ")).toBe("- [ ] milk\n");
    expect(enter("- milk\n- ")).toBe("- milk\n");
  });
});

describe("checkboxFrom", () => {
  it("turns a '[' at the line start into a to-do", () => {
    expect(checkboxFrom("[")).toBe("- [ ] ");
  });

  it("adds no space after a '[ ]' typed in full, so the typed space is the only one", () => {
    expect(checkboxFrom("[ ")).toBe("- [ ]");
    expect(checkboxFrom("- [ ")).toBe("- [ ]");
  });

  it("keeps the indent and replaces a bullet", () => {
    expect(checkboxFrom("  [")).toBe("  - [ ] ");
    expect(checkboxFrom("- [")).toBe("- [ ] ");
    expect(checkboxFrom("    * [")).toBe("    - [ ] ");
  });

  it("leaves brackets inside text alone", () => {
    expect(checkboxFrom("see [")).toBeNull();
    expect(checkboxFrom("- buy [")).toBeNull();
    expect(checkboxFrom("[[")).toBeNull();
    expect(checkboxFrom("")).toBeNull();
  });
});

describe("checkboxOnInput", () => {
  it("makes a to-do when a space is typed inside the auto-closed '[]'", () => {
    expect(checkboxOnInput(" ", "- [", "]")).toBe("- [ ] ");
    expect(checkboxOnInput(" ", "[", "]")).toBe("- [ ] ");
    expect(checkboxOnInput(" ", "  - [", "]")).toBe("  - [ ] ");
  });

  it("still makes a to-do on ']'", () => {
    expect(checkboxOnInput("]", "- [", "")).toBe("- [ ] ");
    expect(checkboxOnInput("]", "- [ ", "]")).toBe("- [ ]");
  });

  it("leaves other spaces alone", () => {
    expect(checkboxOnInput(" ", "- [", "")).toBeNull();
    expect(checkboxOnInput(" ", "see [", "]")).toBeNull();
    expect(checkboxOnInput(" ", "- milk", "")).toBeNull();
    expect(checkboxOnInput("x", "- [", "]")).toBeNull();
  });
});
