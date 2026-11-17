import { useEffect, useRef, useState } from "react";
import { SPACE_COLORS, type SpaceColor } from "./tabs";

interface Props {
  mode: "new" | "rename";
  name: string;
  defaultColor: SpaceColor;
  /** A plain sentence from the db when it refused the name. */
  error?: string | null;
  onDone: (name: string, color: SpaceColor) => void;
  onCancel: () => void;
}

/** Small box under the toolbar's left side: name field, and 6 color dots for a new space. */
export function SpaceBox({ mode, name, defaultColor, error, onDone, onCancel }: Props) {
  const [text, setText] = useState(name);
  const [color, setColor] = useState<SpaceColor>(defaultColor);
  const input = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => input.current?.select(), []);
  useEffect(() => {
    const away = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) onCancel();
    };
    document.addEventListener("mousedown", away);
    return () => document.removeEventListener("mousedown", away);
  });

  return (
    <div className="space-box" ref={box}>
      <input
        ref={input}
        autoFocus
        value={text}
        placeholder="Space name"
        aria-label="Space name"
        spellCheck={false}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") onDone(text.trim(), color);
          else if (e.key === "Escape") onCancel();
        }}
      />
      {mode === "new" && (
        <div className="space-colors">
          {(Object.keys(SPACE_COLORS) as SpaceColor[]).map((c) => (
            <button
              key={c}
              type="button"
              className={c === color ? "on" : ""}
              style={{ background: SPACE_COLORS[c] }}
              aria-label={c}
              onClick={() => {
                setColor(c);
                input.current?.focus();
              }}
            />
          ))}
        </div>
      )}
      {error && <p className="space-error">{error}</p>}
      <div className="space-actions">
        <button type="button" onClick={onCancel}>Cancel</button>
        <button type="button" onClick={() => onDone(text.trim(), color)}>
          {mode === "new" ? "Create" : "Rename"}
        </button>
      </div>
    </div>
  );
}
