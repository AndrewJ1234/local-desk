import { useEffect } from "react";

/** A one-line strip between the tab row and the page. Goes away after 6 seconds or on Undo. */
export function Toast({ text, onUndo, onDone }: { text: string; onUndo?: () => void; onDone(): void }) {
  useEffect(() => {
    const t = setTimeout(onDone, 6000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text]);
  return (
    <div className="browser-toast" role="status">
      <span>{text}</span>
      {onUndo && (
        <button
          onClick={() => {
            onDone();
            onUndo();
          }}
        >
          Undo
        </button>
      )}
    </div>
  );
}
