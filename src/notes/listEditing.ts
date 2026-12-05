// List keys for Markdown notes: Enter continues a bullet or to-do and ends the list on an
// empty item, Backspace removes the marker, and typing "[]" or "[ " at a line start makes a to-do.
import { Prec, type Extension } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { deleteMarkupBackward, insertNewlineContinueMarkupCommand, markdown } from "@codemirror/lang-markdown";

/** Enter: continue the list; on an empty item, end the list (the package default adds a blank line instead). */
export const continueList = insertNewlineContinueMarkupCommand({ nonTightLists: false });

/**
 * The line start that replaces `before` (the line text before the cursor) when "]" is typed, else null.
 * "[]" gives "- [ ] "; "[ ]" typed in full gives "- [ ]", as the owner's own next space follows.
 */
export function checkboxFrom(before: string): string | null {
  const m = /^(\s*)(?:[-*+] )?\[( ?)$/.exec(before);
  if (!m) return null;
  return m[2] ? `${m[1]}- [ ]` : `${m[1]}- [ ] `;
}

/**
 * The line start that replaces `before` when `text` is typed with `next` after the cursor, else null.
 * "]" uses checkboxFrom. A space inside the "[]" that closeBrackets made ("- [|]") also gives
 * "- [ ] ", so the cursor ends outside the brackets.
 */
export function checkboxOnInput(text: string, before: string, next: string): string | null {
  if (text === "]") return checkboxFrom(before);
  if (text === " " && next === "]" && before.endsWith("[")) return checkboxFrom(before);
  return null;
}

// High precedence: closeBrackets would otherwise take the "]" and only step over its own "]".
const checkboxShortcut = Prec.high(
  EditorView.inputHandler.of((view, from, to, text) => {
    if (from !== to) return false;
    const line = view.state.doc.lineAt(from);
    const next = view.state.sliceDoc(from, from + 1);
    const start = checkboxOnInput(text, line.text.slice(0, from - line.from), next);
    if (start === null) return false;
    // closeBrackets may already have put a "]" after the cursor.
    const end = next === "]" ? from + 1 : from;
    view.dispatch({
      changes: { from: line.from, to: end, insert: start },
      selection: { anchor: line.from + start.length },
      userEvent: "input.type",
    });
    return true;
  }),
);

/** Markdown language with the list keys, plus the "[]" to-do shortcut. */
export function notesMarkdown(): Extension {
  return [
    // No underline (setext) headings: a "-" typed under a line would turn the lines above into a heading.
    markdown({ addKeymap: false, extensions: { remove: ["SetextHeading"] } }),
    Prec.high(keymap.of([
      { key: "Enter", run: continueList },
      { key: "Backspace", run: deleteMarkupBackward },
    ])),
    checkboxShortcut,
  ];
}
