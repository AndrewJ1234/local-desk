import { useEffect, useRef, useState } from "react";
import * as api from "../lib/api";

export function CaptureInput(props: {
  onSaved?: () => void;
  onCancel?: () => void;
  autoFocus?: boolean;
  placeholder?: string;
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
      <textarea
        ref={ref}
        value={text}
        placeholder={props.placeholder ?? "Capture a thought… (Enter saves, Shift+Enter newline)"}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) {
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
      <button className="capture-voice" disabled title="Voice journaling comes in step 3">
        🎙
      </button>
      {error && <div className="capture-error">{error}</div>}
    </div>
  );
}
