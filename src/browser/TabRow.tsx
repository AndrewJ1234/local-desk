import { useEffect, useRef, type ReactNode } from "react";
import { plusMenu } from "./menus";
import { isPrivate } from "./privateTabs";
import { NARROW_PX, tileLetter, type Tab } from "./tabs";

interface Props {
  tabs: Tab[];
  visible: number;
  /** The tab just added: only it plays the open animation. */
  fresh?: number;
  awake: Set<number>;
  /** The address field: the visible tab shows it in place of its title. */
  address: ReactNode;
  onPick: (id: number) => void;
  onClose: (id: number) => void;
  onNew: () => void;
  onNewPrivate?: () => void;
  onMenu: (id: number) => void;
}

export function TabRow({ tabs, visible, fresh, awake, address, onPick, onClose, onNew, onNewPrivate, onMenu }: Props) {
  const row = useRef<HTMLDivElement>(null);

  const ids = tabs.map((t) => t.id).join(",");
  // Toggle `narrow` straight on the elements: no state, no re-render per resize.
  useEffect(() => {
    const el = row.current;
    if (!el) return;
    const mark = () =>
      el.querySelectorAll<HTMLElement>(".browser-tab").forEach((t) =>
        t.classList.toggle("narrow", t.getBoundingClientRect().width < NARROW_PX));
    const ro = new ResizeObserver(mark);
    ro.observe(el);
    mark();
    return () => ro.disconnect();
  }, [ids]);

  return (
    <div className="browser-tabs" ref={row}>
      {tabs.map((t) => {
        const title = t.title || "New Tab";
        const priv = isPrivate(t.id);
        // A private tab is never shown hollow: it has no stored state to sleep from.
        const asleep = !priv && !awake.has(t.id);
        if (t.id === visible)
          return (
            <div
              key={t.id}
              className={`browser-tab on${t.id === fresh ? " fresh" : ""}`}
              onContextMenu={(e) => {
                // The field keeps its own text menu (copy, paste).
                if (e.target instanceof HTMLInputElement) return;
                e.preventDefault();
                onMenu(t.id);
              }}
            >
              {address}
            </div>
          );
        return (
          <div
            key={t.id}
            className={`browser-tab${asleep ? " asleep" : ""}${t.id === fresh ? " fresh" : ""}${priv ? " private" : ""}`}
            title={asleep ? `${title} (asleep)` : title}
            onClick={() => onPick(t.id)}
            onContextMenu={(e) => {
              e.preventDefault();
              onMenu(t.id);
            }}
          >
            <span className={`browser-tile${t.keep_awake ? " kept" : ""}`}>
              {t.keep_awake ? (
                <svg width="10" height="10" viewBox="0 0 16 16" aria-hidden="true">
                  <path d="M13 10.5A6 6 0 0 1 5.5 3a6 6 0 1 0 7.5 7.5z" fill="currentColor" />
                </svg>
              ) : (
                tileLetter(t)
              )}
            </span>
            <span className="browser-tab-label">{title}</span>
            <button
              className="browser-tab-x"
              aria-label="Close tab"
              onClick={(e) => {
                e.stopPropagation();
                onClose(t.id);
              }}
            >
              <svg width="8" height="8" viewBox="0 0 10 10" aria-hidden="true">
                <path d="M2 2l6 6M8 2l-6 6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
              </svg>
            </button>
          </div>
        );
      })}
      <button className="browser-tab-plus" aria-label="New tab"
        onClick={onNew}
        onContextMenu={(e) => {
          e.preventDefault();
          if (onNewPrivate) void plusMenu(onNewPrivate);
        }}
      >
        <svg width="11" height="11" viewBox="0 0 12 12" aria-hidden="true">
          <path d="M6 1.5v9M1.5 6h9" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      </button>
    </div>
  );
}
