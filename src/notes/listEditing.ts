// List keys for Markdown notes: Enter continues a bullet or to-do and ends the list on an
// empty item, Backspace removes the marker, and typing "[]" at a line start makes a to-do.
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

// High precedence: closeBrackets would otherwise take the "]" and only step over its own "]".
const checkboxShortcut = Prec.high(
  EditorView.inputHandler.of((view, from, to, text) => {
    if (text !== "]" || from !== to) return false;
    const line = view.state.doc.lineAt(from);
    const start = checkboxFrom(line.text.slice(0, from - line.from));
    if (start === null) return false;
    // closeBrackets may already have put a "]" after the cursor.
    const end = view.state.sliceDoc(from, from + 1) === "]" ? from + 1 : from;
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
    markdown({ addKeymap: false }),
    Prec.high(keymap.of([
      { key: "Enter", run: continueList },
      { key: "Backspace", run: deleteMarkupBackward },
    ])),
    checkboxShortcut,
  ];
}
