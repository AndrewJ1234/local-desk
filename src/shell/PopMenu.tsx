import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { menuPlace } from "./menuPlace";

/** A row: a command (with an optional check and key hint), a separator, or a row of color swatches. */
export type PopItem =
  | { label: string; checked?: boolean; hint?: string; onSelect: () => void }
  | "separator"
  | { swatches: { color: string; label: string; checked: boolean; onSelect: () => void }[] };

const isCommand = (i: PopItem): i is Extract<PopItem, { label: string }> => typeof i === "object" && "label" in i;

/**
 * Dropdown under `at` (the button's rect), drawn in the app's own greys in place of the macOS
 * menu's blue highlight. Kept inside the window (see menuPlace). Closes on a pick, Escape, or a click outside. Arrow keys move, Enter picks.
 */
export function PopMenu({ at, items, onClose }: { at: DOMRect; items: PopItem[]; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const commands = items.filter(isCommand);
  const [cur, setCur] = useState(() => Math.max(0, commands.findIndex((c) => c.checked)));

  const [pos, setPos] = useState({ left: at.left, top: at.bottom + 4 });

  useEffect(() => ref.current?.focus(), []);
  // Measure once drawn, then move it inside the window before the paint.
  useLayoutEffect(() => {
    const el = ref.current;
    if (el) setPos(menuPlace(at, el.offsetWidth, el.offsetHeight, window.innerWidth, window.innerHeight));
  }, [at]);

  const pick = (run: () => void) => {
    onClose();
    run();
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") onClose();
    else if (e.key === "ArrowDown") setCur((i) => (i + 1) % commands.length);
    else if (e.key === "ArrowUp") setCur((i) => (i - 1 + commands.length) % commands.length);
    else if (e.key === "Enter" && commands[cur]) pick(commands[cur].onSelect);
    else return;
    e.preventDefault();
  };

  let n = -1;
  return createPortal(
    <div className="pop-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={ref}
        className="pop-menu"
        role="menu"
        tabIndex={-1}
        style={pos}
        onKeyDown={onKey}
      >
        {items.map((item, i) => {
          if (item === "separator") return <div key={i} className="pop-sep" role="separator" />;
          if (!isCommand(item))
            return (
              <div key={i} className="pop-swatches" role="group" aria-label="Color">
                {item.swatches.map((s) => (
                  <button
                    key={s.label}
                    className={s.checked ? "pop-swatch on" : "pop-swatch"}
                    style={{ background: s.color }}
                    role="menuitemradio"
                    aria-checked={s.checked}
                    aria-label={s.label}
                    title={s.label}
                    onClick={() => pick(s.onSelect)}
                  />
                ))}
              </div>
            );
          const idx = ++n;
          return (
            <div
              key={i}
              className={idx === cur ? "pop-item on" : "pop-item"}
              role={item.checked === undefined ? "menuitem" : "menuitemcheckbox"}
              aria-checked={item.checked}
              onPointerEnter={() => setCur(idx)}
              onClick={() => pick(item.onSelect)}
            >
              <span className="pop-check">{item.checked ? "✓" : ""}</span>
              <span className="pop-label">{item.label}</span>
              {item.hint && <span className="pop-hint">{item.hint}</span>}
            </div>
          );
        })}
      </div>
    </div>,
    document.body,
  );
}
