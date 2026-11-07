import { useEffect } from "react";
import { FileSearch } from "../search/FileSearch";
import { openHit } from "../search/openHit";

/** ⌘P "go to file" box. */
export function FilePalette(props: { open: boolean; onClose: () => void }) {
  useEffect(() => {
    if (!props.open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") props.onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [props.open, props.onClose]);

  if (!props.open) return null;

  return (
    <div className="palette-backdrop" onClick={props.onClose}>
      <div className="palette" onClick={(e) => e.stopPropagation()}>
        <FileSearch
          onOpen={(hit) => {
            props.onClose();
            // WKWebView has no toast; same alert the palette's other commands use.
            void openHit(hit).catch((e) => window.alert(String(e)));
          }}
        />
      </div>
    </div>
  );
}
