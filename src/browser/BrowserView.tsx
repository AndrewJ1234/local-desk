import { useEffect, useRef, useState } from "react";
import { browserGo, browserNav, browserOpen, browserPlace, onBrowserPage, type Rect } from "../lib/api";
import { displayAddress, sealOf } from "./address";
import { takePendingUrl } from "./open";
import { on } from "../lib/events";

// ponytail: one tab with a fixed id; phase 2 adds the tab row, spaces and sleeping tabs.
const TAB = 1;

function rectOf(el: HTMLElement): Rect {
  const r = el.getBoundingClientRect();
  return { x: r.left, y: r.top, w: r.width, h: r.height };
}

function typing(el: Element | null): boolean {
  return el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || (el as HTMLElement | null)?.isContentEditable === true;
}

function Seal({ url }: { url: string }) {
  const seal = sealOf(url);
  if (seal === "secure")
    return (
      <span className="browser-seal secure" title="Secure connection">
        <svg width="13" height="13" viewBox="0 0 16 16" aria-label="Secure connection">
          <path d="M8 1.5l1.6 1.2 2-.1.6 1.9 1.6 1.2-.7 1.9.7 1.9-1.6 1.2-.6 1.9-2-.1L8 14.5l-1.6-1.2-2 .1-.6-1.9-1.6-1.2.7-1.9-.7-1.9 1.6-1.2.6-1.9 2 .1z" fill="currentColor" opacity=".22" />
          <path d="M5.3 8.2l1.8 1.8 3.6-3.8" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
    );
  if (seal === "insecure")
    return (
      <span className="browser-seal insecure" title="This page does not use https">
        <svg width="13" height="13" viewBox="0 0 16 16" aria-hidden="true">
          <path d="M8 2.2l6.2 11H1.8z" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
          <path d="M8 6.5v3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          <circle cx="8" cy="11.4" r=".8" fill="currentColor" />
        </svg>
        Not Secure
      </span>
    );
  return null;
}

function Chevron({ d, label, onClick, disabled }: { d: string; label: string; onClick(): void; disabled: boolean }) {
  return (
    <button className="browser-icon" title={label} aria-label={label} onClick={onClick} disabled={disabled}>
      <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
        <path d={d} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </button>
  );
}

/** Browser workspace (⌘1). The page is a native webview that Rust places over `.browser-page`. */
export function BrowserView({ active, covered }: { active: boolean; covered: boolean }) {
  const page = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const [opened, setOpened] = useState(false);
  const [url, setUrl] = useState("");
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const unlisten = onBrowserPage((p) => {
      if (p.id !== TAB) return;
      setUrl(p.url);
      if (p.title !== null) setTitle(p.title);
    });
    return () => void unlisten.then((f) => f());
  }, []);

  // The native view draws above the DOM: hide it whenever the page area is not on screen
  // or an app popover covers it, and follow the page area's size otherwise.
  const shown = active && !covered && opened;
  useEffect(() => {
    const el = page.current;
    if (!el || !opened) return;
    const place = () => void browserPlace(TAB, shown ? rectOf(el) : null).catch((e) => setError(String(e)));
    place();
    if (!shown) return;
    const observer = new ResizeObserver(place);
    observer.observe(el);
    window.addEventListener("resize", place);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", place);
    };
  }, [shown, opened]);

  // `/` focuses the address field while the focus is in the app's own controls.
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey || typing(document.activeElement)) return;
      e.preventDefault();
      field.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active]);

  const go = async (input: string) => {
    try {
      if (opened) {
        await browserGo(TAB, input);
      } else {
        await browserOpen(TAB, input, rectOf(page.current!));
        setOpened(true);
      }
      setError(null);
    } catch (e) {
      setError(String(e));
    }
  };

  // A headline from Today waits as a pending URL; load it through the same path as the address field.
  useEffect(() => {
    const take = () => {
      const u = takePendingUrl();
      if (u) void go(u);
    };
    take();
    return on("browser-open", take);
  });

  const nav = (action: "back" | "forward" | "reload") =>
    void browserNav(TAB, action).catch((e) => setError(String(e)));

  return (
    <div className="browser">
      <div className="browser-toolbar">
        <div className="browser-nav">
          <Chevron d="M10 3L5 8l5 5" label="Back" onClick={() => nav("back")} disabled={!opened} />
          <Chevron d="M6 3l5 5-5 5" label="Forward" onClick={() => nav("forward")} disabled={!opened} />
        </div>
        <div className="browser-address" title={title}>
          {!editing && <Seal url={url} />}
          {!editing && !opened && (
            <span className="browser-hint" aria-hidden="true">
              <svg width="12" height="12" viewBox="0 0 16 16">
                <circle cx="7" cy="7" r="4.8" fill="none" stroke="currentColor" strokeWidth="1.6" />
                <path d="M10.6 10.6L14 14" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
              </svg>
              Search Google or enter website
            </span>
          )}
          <input
            ref={field}
            value={editing ? text : displayAddress(url)}
            spellCheck={false}
            autoCorrect="off"
            autoCapitalize="off"
            aria-label="Address"
            onChange={(e) => setText(e.target.value)}
            onFocus={(e) => {
              setText(url === "about:blank" ? "" : url);
              setEditing(true);
              const input = e.currentTarget;
              requestAnimationFrame(() => input.select());
            }}
            onBlur={() => setEditing(false)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && text.trim()) {
                void go(text.trim());
                e.currentTarget.blur();
              } else if (e.key === "Escape") {
                e.currentTarget.blur();
              }
            }}
          />
          {opened && (
            <button className="browser-icon small" title="Reload" aria-label="Reload" onClick={() => nav("reload")}>
              <svg width="13" height="13" viewBox="0 0 16 16" aria-hidden="true">
                <path d="M13 8a5 5 0 1 1-1.6-3.7M13 2.5v3h-3" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
          )}
        </div>
        <div />
      </div>
      <div className="browser-page" ref={page}>
        {error && <p className="browser-note">{error}</p>}
      </div>
    </div>
  );
}
