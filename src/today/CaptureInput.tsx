import { useEffect, useRef, useState } from "react";
import * as api from "../lib/api";
import { Icon } from "../shell/Icon";
import { startDictation } from "../dictation/Dictation";

export function CaptureInput(props: {
  onSaved?: () => void;
  onCancel?: () => void;
  autoFocus?: boolean;
  placeholder?: string;
  /** Show the dictation button (main window only; the capture window has no microphone access). */
  voice?: boolean;
}) {
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const ref = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (props.autoFocus) ref.current?.focus();
  }, [props.autoFocus]);

  const save = async () => {
    if (!text.trim()) {
      props.onCancel?.();
      return;
    }
    try {
      await api.capture(text);
      setText("");
      setError(null);
      props.onSaved?.();
    } catch (e) {
      setError(String(e));
    }
  };

  return (
    <div className="capture-input">
      <div className="capture-field">
        <textarea
          ref={ref}
          rows={1}
          value={text}
          aria-label="Capture a thought"
          placeholder={props.placeholder ?? "Capture a thought"}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.metaKey) {
              e.preventDefault();
              void save();
            } else if (e.key === "Escape") {
              if (props.onCancel) {
                e.preventDefault();
                props.onCancel();
              } else {
                setText("");
              }
            }
          }}
        />
        <kbd className="capture-hint" title="Enter saves · Shift+Enter adds a line">⏎</kbd>
        {props.voice && (
          <button
            className="capture-voice"
            aria-label="Dictate"
            title="Dictate (double-tap right ⌥)"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              ref.current?.focus();
              void startDictation();
            }}
          >
            <Icon name="mic" />
          </button>
        )}
      </div>
      {error && <div className="capture-error">{error}</div>}
    </div>
  );
}
