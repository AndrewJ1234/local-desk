// List keys for Markdown notes: Enter continues a bullet or to-do and ends the list on an
// empty item, Backspace removes the marker, Tab / Shift+Tab indent and outdent a list item,
// and typing "[]" or "[ " at a line start makes a to-do.
import { Prec, type Extension, type StateCommand } from "@codemirror/state";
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

const LIST_ITEM = /^\s*(?:[-*+]|\d+[.)])\s/;

/** Moves the list item under the cursor two spaces in (`by` 2) or out (`by` -2); false off a list item. */
const shiftList =
  (by: 2 | -2): StateCommand =>
  ({ state, dispatch }) => {
    const line = state.doc.lineAt(state.selection.main.head);
    if (!LIST_ITEM.test(line.text)) return false;
    const lead = /^ */.exec(line.text)![0].length;
    const change = by > 0 ? { from: line.from, insert: "  " } : { from: line.from, to: line.from + Math.min(2, lead) };
    dispatch(state.update({ changes: change, userEvent: by > 0 ? "input.indent" : "delete.dedent" }));
    return true;
  };

/** Tab on a list item indents it; elsewhere Tab is left alone (focus moves on, as before). */
export const indentList = shiftList(2);
/** Shift+Tab on a list item outdents it. */
export const outdentList = shiftList(-2);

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
      { key: "Tab", run: indentList },
      { key: "Shift-Tab", run: outdentList },
    ])),
    checkboxShortcut,
  ];
}
