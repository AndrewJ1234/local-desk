import { EditorState, type Extension } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { pickFiles } from "./attachments";

/** How a command changes the line: replace its marker, make a divider, insert text at the "/",
 * or attach files (the "/query" is removed, then the macOS picker opens). */
type Apply =
  | { kind: "line"; prefix: string }
  | { kind: "divider" }
  | { kind: "insert"; text: string; cursorInside: number }
  | { kind: "attach" };

export type Command = { name: string; description: string; markdown: string } & Apply;

const line = (name: string, description: string, prefix: string): Command => ({
  name,
  description,
  markdown: prefix.trim(),
  kind: "line",
  prefix,
});

export const COMMANDS: Command[] = [
  line("To-do", "A box you can check off", "- [ ] "),
  line("Heading 1", "Big title for the page", "# "),
  line("Heading 2", "Section title; can fold", "## "),
  line("Heading 3", "Small section title; can fold", "### "),
  line("Bullet list", "A simple list", "- "),
  line("Numbered list", "A list with 1, 2, 3", "1. "),
  line("Quote", "Text from someone else", "> "),
  { name: "Divider", description: "A line between parts", markdown: "---", kind: "divider" },
  { name: "Link", description: "A link to a web page", markdown: "[text](https://)", kind: "insert", text: "[text](https://)", cursorInside: 1 },
  { name: "Link to a note", description: "Connect to another note", markdown: "[[]]", kind: "insert", text: "[[]]", cursorInside: 2 },
  { name: "File…", description: "Attach an image or file", markdown: "", kind: "attach" },
];

const MARKER = /^(\s*)(?:#{1,6} |- \[[ xX]\] |[-*] |\d+\. |> )/;

/** Applies a command to one line. Offsets are within the line; `/query` is removed first. */
export function applyCommand(
  lineText: string,
  slashFrom: number,
  cursor: number,
  cmd: Command,
): { text: string; cursor: number } {
  const before = lineText.slice(0, slashFrom);
  const after = lineText.slice(cursor);
  if (cmd.kind === "attach") {
    return { text: before + after, cursor: slashFrom };
  }
  if (cmd.kind === "insert") {
    return { text: before + cmd.text + after, cursor: slashFrom + cmd.cursorInside };
  }
  if (cmd.kind === "divider") {
    return { text: `---\n${(before + after).trim()}`, cursor: 4 };
  }
  const text = (before + after).trimEnd().replace(MARKER, "$1");
  const indent = /^\s*/.exec(text)?.[0] ?? "";
  const out = indent + cmd.prefix + text.slice(indent.length);
  return { text: out, cursor: out.length };
}

// Structural types for CodeMirror's completion API (provided by basicSetup).
type SlashView = Pick<EditorView, "state" | "dispatch">;
interface CompletionContext {
  matchBefore(re: RegExp): { from: number; to: number; text: string } | null;
}

/** Offers the "/" menu when "/" starts a line or follows whitespace. */
export function slashCompletions(ctx: CompletionContext) {
  const m = ctx.matchBefore(/(?:^|\s)\/[\w-]*$/);
  if (!m) return null;
  const from = m.from + (m.text.startsWith("/") ? 0 : 1);
  const query = m.text.slice(m.text.indexOf("/") + 1).toLowerCase();
  return {
    from,
    filter: false, // we match by name here, since the typed text starts with "/"
    options: COMMANDS.filter((c) => c.name.toLowerCase().includes(query)).map((cmd) => ({
      label: cmd.name,
      detail: cmd.markdown,
      info: cmd.description,
      apply(view: SlashView, _completion: unknown, start: number, end: number) {
        const doc = view.state.doc;
        const l = doc.lineAt(start);
        const r = applyCommand(l.text, start - l.from, end - l.from, cmd);
        // `---` right under text is a setext heading underline; a blank line keeps it a divider.
        const pad = cmd.kind === "divider" && l.from > 0 && doc.lineAt(l.from - 1).text.trim() !== "" ? "\n" : "";
        view.dispatch({
          changes: { from: l.from, to: l.to, insert: pad + r.text },
          selection: { anchor: l.from + pad.length + r.cursor },
        });
        if (cmd.kind === "attach") pickFiles(view, l.from + r.cursor);
      },
    })),
  };
}

/** The "/" command menu, through the same autocomplete channel as `[[`. */
export function slashExtension(): Extension {
  return EditorState.languageData.of(() => [{ autocomplete: slashCompletions }]);
}
