import type { Extension } from "@codemirror/state";
import { EditorView, ViewPlugin } from "@codemirror/view";
import { on } from "../lib/events";
import * as api from "../lib/api";
import { toPoints } from "../shell/zoom";

let lastFocused: EditorView | null = null;

/** The last-focused note answers "share-note" by opening the Share menu at its cursor. `flush` saves pending edits first. */
export function shareNote(path: string, flush: () => Promise<void>, onError: (msg: string) => void): Extension {
  return [
    ViewPlugin.define((view) => {
      const off = on("share-note", async () => {
        if (lastFocused !== view) return;
        const at = view.coordsAtPos(view.state.selection.main.head);
        const box = view.dom.getBoundingClientRect();
        try {
          await flush();
          await api.shareNote(path, toPoints(at?.left ?? box.left), toPoints(at?.bottom ?? box.top));
        } catch (e) {
          onError(`Could not share: ${api.errorText(e)}`);
        }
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
  ];
}
