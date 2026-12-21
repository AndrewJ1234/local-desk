import type { Extension } from "@codemirror/state";
import { EditorView, keymap, ViewPlugin } from "@codemirror/view";
import { on } from "../../lib/events";

let lastFocused: EditorView | null = null;

/** ⌥⌘Y, or "note-history" from the palette on the last-focused note, toggles its History panel. `flush` saves pending edits first. */
export function noteHistory(flush: () => Promise<void>, toggle: () => void): Extension {
  const run = async () => {
    await flush();
    toggle();
  };
  return [
    ViewPlugin.define((view) => {
      const off = on("note-history", () => {
        if (lastFocused === view) void run();
      });
      return {
        destroy() {
          off();
          if (lastFocused === view) lastFocused = null;
        },
      };
    }),
    EditorView.domEventHandlers({
      focus(_, view) {
        lastFocused = view;
      },
    }),
    keymap.of([
      {
        key: "Mod-Alt-y",
        preventDefault: true,
        run: () => {
          void run();
          return true;
        },
      },
    ]),
  ];
}
