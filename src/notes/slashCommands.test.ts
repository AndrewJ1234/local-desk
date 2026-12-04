import { describe, expect, it } from "vitest";
import { EditorState } from "@codemirror/state";
import { COMMANDS, applyCommand, slashCompletions } from "./slashCommands";

const cmd = (name: string) => COMMANDS.find((c) => c.name === name)!;

describe("applyCommand", () => {
  it("to-do on an empty line", () => {
    expect(applyCommand("/todo", 0, 5, cmd("To-do"))).toEqual({ text: "- [ ] ", cursor: 6 });
  });
  it("heading 2 replaces a bullet marker", () => {
    expect(applyCommand("- buy milk /h", 11, 13, cmd("Heading 2")).text).toBe("## buy milk");
  });
  it("bullet replaces a heading marker", () => {
    expect(applyCommand("## x/b", 4, 6, cmd("Bullet list"))).toEqual({ text: "- x", cursor: 3 });
  });
  it("slash in the middle removes only /query", () => {
    expect(applyCommand("a /q b", 2, 4, cmd("Quote")).text).toBe("> a  b");
  });
  it("divider moves trailing text to the next line", () => {
    expect(applyCommand("/div after", 0, 4, cmd("Divider"))).toEqual({ text: "---\nafter", cursor: 4 });
  });
  it("link puts the cursor after [", () => {
    expect(applyCommand("see /li", 4, 7, cmd("Link"))).toEqual({ text: "see [text](https://)", cursor: 5 });
  });
  it("link to a note puts the cursor between the brackets", () => {
    expect(applyCommand("/ln", 0, 3, cmd("Link to a note"))).toEqual({ text: "[[]]", cursor: 2 });
  });
});

describe("slashCompletions", () => {
  const ctxFor = (text: string) => ({
    matchBefore(re: RegExp) {
      const m = re.exec(text);
      return m ? { from: m.index, to: text.length, text: m[0] } : null;
    },
  });
  it("is null when / follows a non-space", () => {
    expect(slashCompletions(ctxFor("https:/"))).toBeNull();
  });
  it("from points at the slash and names filter", () => {
    const r = slashCompletions(ctxFor("a /he"));
    expect(r?.from).toBe(2);
    expect(r?.options.map((o) => o.label)).toEqual(["Heading 1", "Heading 2", "Heading 3"]);
    expect(slashCompletions(ctxFor("/to"))?.options[0].label).toBe("To-do");
  });
});

describe("slash apply on a real document", () => {
  const run = (doc: string, pos: number, name: string) => {
    let state = EditorState.create({ doc, selection: { anchor: pos } });
    const view = {
      get state() {
        return state;
      },
      dispatch(spec: Parameters<EditorState["update"]>[0]) {
        state = state.update(spec).state;
      },
    };
    const cmd = COMMANDS.find((c) => c.name === name)!;
    const slash = doc.lastIndexOf("/", pos);
    const res = slashCompletions({
      matchBefore: (re: RegExp) => {
        const line = state.doc.lineAt(pos);
        const m = re.exec(line.text.slice(0, pos - line.from));
        return m ? { from: line.from + m.index, to: pos, text: m[0] } : null;
      },
    })!;
    res.options.find((o) => o.label === cmd.name)!.apply(view, null, slash, pos);
    return { text: state.doc.toString(), cursor: state.selection.main.head };
  };

  it("adds a blank line so a divider under text stays a divider", () => {
    expect(run("hello\n/div", 10, "Divider")).toEqual({ text: "hello\n\n---\n", cursor: 11 });
  });

  it("does not pad a divider after a blank line", () => {
    expect(run("hello\n\n/div", 11, "Divider").text).toBe("hello\n\n---\n");
  });

  it("turns a line into a to-do in one change", () => {
    expect(run("a\nbuy milk /to", 14, "To-do")).toEqual({ text: "a\n- [ ] buy milk", cursor: 16 });
  });
});

describe("File…", () => {
  it("removes the typed /query and leaves the cursor there", () => {
    expect(applyCommand("notes /fil", 6, 10, cmd("File…"))).toEqual({ text: "notes ", cursor: 6 });
  });
});
