# Notes Editor: "/" Commands and a Live Look

**Date:** 2026-11-08
**Conforms to:** `2026-11-05-vision-design.md` §8.3 (notes are plain `.md` files that any other tool can read).
**Approved prototype:** `.superpowers/brainstorm/25878-1794149996/content/editor-prototype-v4.html`. The owner looked at four versions on 2026-11-08 and said "you can continue working on it now".

## 1. Intent

The owner wants a little of Notion's ease — "/" for a to-do, headings, hiding things — "but not something too complex", and "I also like the feeling of just markdown". So the file **stays plain Markdown**. The editor only writes Markdown for the owner and shows it in a cleaner way.

Done when, in a Markdown note:
1. typing `/` opens a quiet list of commands, typing letters filters it, and ↩ writes the Markdown;
2. headings look like headings, to-dos look like checkboxes that you can click, and Markdown marks fade away on lines where the cursor is not;
3. a section under a heading folds and unfolds.

## 2. Goals, non-goals, anti-goals

**Goals**
1. **"/" menu**, only in Markdown files. It opens when `/` is typed at the start of a line or after a space. The commands are:

   | Command | Writes |
   |---|---|
   | To-do | `- [ ] ` |
   | Heading 1 | `# ` |
   | Heading 2 | `## ` |
   | Heading 3 | `### ` |
   | Bullet list | `- ` |
   | Numbered list | `1. ` |
   | Quote | `> ` |
   | Divider | `---` on its own line |
   | Link | `[text](https://)` |
   | Link to a note | `[[]]`, with the cursor inside it |

   - Each row shows the name and the Markdown, in dim grey. Only the selected row shows its one-line description.
   - **Line kinds replace the line's existing marker.** For example, Heading 2 on `- buy milk` gives `## buy milk`.
   - **Inserts** (both links) go where the cursor is.
   - `/` followed by a space, or Esc, closes the menu. The menu is attached to the text, so it scrolls with it.
2. **Live look** (Markdown files only):
   - Prose font (SF) and no line numbers.
   - Heading lines are larger.
   - `- [ ]` and `- [x]` show as a checkbox. A click toggles the `x` in the file, and a done item is dimmed with a line through it.
   - On lines **without** the cursor, the marks are hidden: `#`, list and quote markers, `**`, backticks, and the `(url)` part of `[text](url)`.
   - The cursor's line shows the raw Markdown.
3. **Folding:** this already exists (lang-markdown folds sections under headings, and basicSetup has the fold gutter). Only its look changes: the arrow shows when the pointer is over it or when the section is folded.
4. **Lists continue on ↩:** this already exists (lang-markdown's keymap). No change.

**Non-goals:** new block kinds (toggles, columns, callouts, colors), drag handles, embeds, a separate preview mode, and any change to code files.

**Anti-goals:**
- A saved file that differs from what plain Markdown would hold, such as hidden blocks or special syntax.
- A loud UI. The owner wants it "subtle and minimalistic, not using blue": the selected row is a faint white overlay, with no colored fills and no icon tiles.

## 3. How it works

- `src/notes/slashCommands.ts`:
  - the command list;
  - a pure `applyCommand(line, slashFrom, cursor, command)` that returns `{ text, cursor }` for that line;
  - a CodeMirror completion source. It is added through `languageData` autocomplete, in the same way as the existing `[[` completion, so it uses basicSetup's autocompletion.
- `src/notes/livePreview.ts`:
  - a `ViewPlugin` that builds decorations from the Markdown syntax tree for the visible ranges;
  - it is rebuilt when the document, the selection, the viewport or the tree changes;
  - a pure `toggleTask(lineText)` for the checkbox click;
  - a pure function from `EditorState` to decoration specs, so that tests can run without a DOM.
- **Styling:**
  - the editor host gets a `notes` class for Markdown files;
  - CSS hides the line-number gutter there and sets the prose font and heading sizes;
  - the autocomplete tooltip and fold gutter get the quiet grey look in `EditorPane`'s theme.
  - The `[[` completion also loses its blue selected row, so that both menus look the same.
- No new runtime dependency is needed. `@codemirror/autocomplete` is already installed through `codemirror`. If a direct import is needed, it is added as a direct dependency at the same version.

## 4. Calls the assistant made (owner to check)

- The commands are the ten in the table and nothing more.
- On the cursor's line, the marks show at full strength, and they are not dimmed. This is simpler, and it matches the prototype.
- Code files keep line numbers and the monospace font. They have no "/" menu and no live look.
