import { useEffect, useRef, useState } from "react";
import {
  browserClose,
  browserData,
  browserGo,
  browserNav,
  browserOpen,
  browserPlace,
  browserTabAdd,
  browserTabDelete,
  browserTabSeen,
  onBrowserPage,
  onMenuBrowser,
  type Rect,
} from "../lib/api";
import { TabRow } from "./TabRow";
import { activeSpaceId, awakeIds, syncPlan, visibleTabId, type BrowserData } from "./tabs";
import { displayAddress, sealOf } from "./address";
import { takePendingUrl } from "./open";
import { on } from "../lib/events";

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

/** Browser workspace (⌘1). Each awake tab is a native webview that Rust places over `.browser-page`. */
export function BrowserView({ active, covered }: { active: boolean; covered: boolean }) {
  const page = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const [data, setData] = useState<BrowserData | null>(null);
  const [visible, setVisible] = useState(-1);
  const [fresh, setFresh] = useState<number>();
  const [text, setText] = useState("");
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // All webview work runs one step at a time, so fast clicks cannot open a view twice.
  // `data`, `visible` and `open` are only written inside the chain; the refs hold the latest values.
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const dataRef = useRef<BrowserData | null>(null);
  const visibleRef = useRef(-1);
  const open = useRef(new Set<number>());
  const run = (fn: () => Promise<unknown>) => {
    queue.current = queue.current.then(fn).catch((e) => setError(String(e)));
  };

  const tab = data?.tabs.find((t) => t.id === visible);
  const url = tab?.url ?? "";
  const shown = active && !covered;
  const shownRef = useRef(shown);
  shownRef.current = shown;
  const activeRef = useRef(active);
  activeRef.current = active;

  // Makes `vis` the visible tab, then closes webviews that should sleep and opens the visible one.
  const apply = async (next: BrowserData, vis: number) => {
    const prev = visibleRef.current;
    dataRef.current = next;
    visibleRef.current = vis;
    setData(next);
    setVisible(vis);
    const t = next.tabs.find((x) => x.id === vis);
    if (!t) return;
    if (prev !== vis && open.current.has(prev)) await browserPlace(prev, null);
    const plan = syncPlan(open.current, awakeIds(next.tabs, vis), t);
    for (const id of plan.close) {
      await browserClose(id);
      open.current.delete(id);
    }
    if (plan.open !== null) {
      await browserOpen(plan.open, t.url, rectOf(page.current!));
      open.current.add(plan.open);
      if (!shownRef.current) await browserPlace(plan.open, null);
    }
  };

  const switchTo = async (id: number) => {
    setFresh(undefined);
    if (id !== visibleRef.current) await apply(await browserTabSeen(id), id);
  };
  const pick = (id: number) => run(() => switchTo(id));

  const addTab = (url: string) =>
    run(async () => {
      const d0 = dataRef.current!;
      const cur = d0.tabs.find((t) => t.id === visibleRef.current)!;
      const at = d0.tabs.filter((t) => t.space === cur.space).findIndex((t) => t.id === cur.id) + 1;
      const d1 = await browserTabAdd(cur.space, at, url);
      const known = new Set(d0.tabs.map((t) => t.id));
      const id = d1.tabs.find((t) => !known.has(t.id))!.id;
      setFresh(id);
      await apply(d1, id);
    });

  const closeTab = (id: number) =>
    run(async () => {
      const d0 = dataRef.current!;
      const t = d0.tabs.find((x) => x.id === id);
      if (!t) return;
      const mates = d0.tabs.filter((x) => x.space === t.space);
      const i = mates.findIndex((x) => x.id === id);
      const d1 = await browserTabDelete(id);
      open.current.delete(id);
      if (id !== visibleRef.current) return apply(d1, visibleRef.current);
      const next = mates[i + 1] ?? mates[i - 1];
      // Closing the space's only tab: the db added a new empty one, which is already the newest.
      if (!next) return apply(d1, visibleTabId(d1, t.space));
      return apply(await browserTabSeen(next.id), next.id);
    });

  const nav = (action: "back" | "forward" | "reload") =>
    run(async () => {
      const id = visibleRef.current;
      if (open.current.has(id)) await browserNav(id, action);
    });

  // Enter in the address field: an empty (never opened) tab opens its webview, others navigate.
  const go = (input: string) =>
    run(async () => {
      const id = visibleRef.current;
      if (open.current.has(id)) {
        await browserGo(id, input);
      } else {
        await browserOpen(id, input, rectOf(page.current!));
        open.current.add(id);
        if (!shownRef.current) await browserPlace(id, null);
      }
      setError(null);
    });

  useEffect(() => {
    run(async () => {
      const d = await browserData();
      await apply(d, visibleTabId(d, activeSpaceId(d)));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const unlisten = onBrowserPage((p) => {
      setData((d) =>
        d && { ...d, tabs: d.tabs.map((t) => (t.id === p.id ? { ...t, url: p.url, title: p.title ?? t.title } : t)) });
      dataRef.current &&= {
        ...dataRef.current,
        tabs: dataRef.current.tabs.map((t) => (t.id === p.id ? { ...t, url: p.url, title: p.title ?? t.title } : t)),
      };
    });
    return () => void unlisten.then((f) => f());
  }, []);

  // The native view draws above the DOM: hide it whenever the page area is not on screen
  // or an app popover covers it, follow the page area's size otherwise, and hide it when
  // another tab becomes the visible one.
  useEffect(() => {
    const el = page.current;
    if (!el || visible < 0) return;
    const id = visible;
    const place = () =>
      run(async () => {
        if (open.current.has(id)) await browserPlace(id, shown ? rectOf(el) : null);
      });
    place();
    const observer = new ResizeObserver(place);
    if (shown) {
      observer.observe(el);
      window.addEventListener("resize", place);
    }
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", place);
      run(async () => {
        if (open.current.has(id)) await browserPlace(id, null);
      });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown, visible]);

  useEffect(() => setError(null), [visible]);

  // An empty tab waits for an address: focus the field when it becomes the visible one.
  useEffect(() => {
    if (active && tab && tab.url === "") field.current?.focus();
  }, [active, visible, tab?.url === ""]);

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

  // Browser menu (⌘L, ⌘R, ⌘[, ⌘], ⌘1-⌘9 in the Spaces menu) and ⌘T / ⌘W: only while the Browser shows.
  useEffect(() => {
    const unlisten = onMenuBrowser((id) => {
      if (!activeRef.current) return;
      if (id === "location") field.current?.focus();
      else if (id === "reload" || id === "back" || id === "forward") nav(id);
      else if (id.startsWith("space-")) {
        const n = Number(id.slice(6)) - 1;
        run(async () => {
          const d = dataRef.current;
          if (d?.spaces[n]) await switchTo(visibleTabId(d, d.spaces[n].id));
        });
      }
    });
    const offNew = on("browser-new-tab", () => activeRef.current && dataRef.current && addTab(""));
    const offClose = on("browser-close-tab", () => activeRef.current && closeTab(visibleRef.current));
    return () => {
      void unlisten.then((f) => f());
      offNew();
      offClose();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A headline from Today waits as a pending URL; it opens in a new tab after the visible one.
  const loaded = data !== null;
  useEffect(() => {
    if (!loaded) return;
    const take = () => {
      const u = takePendingUrl();
      if (u) addTab(u);
    };
    take();
    return on("browser-open", take);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded]);

  const live = url !== "";
  return (
    <div className="browser">
      <div className="browser-toolbar">
        <div className="browser-nav">
          <Chevron d="M10 3L5 8l5 5" label="Back" onClick={() => nav("back")} disabled={!live} />
          <Chevron d="M6 3l5 5-5 5" label="Forward" onClick={() => nav("forward")} disabled={!live} />
        </div>
        <div className="browser-address" title={tab?.title}>
          {!editing && <Seal url={url} />}
          {!editing && !live && (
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
                go(text.trim());
                e.currentTarget.blur();
              } else if (e.key === "Escape") {
                e.currentTarget.blur();
              }
            }}
          />
          {live && (
            <button className="browser-icon small" title="Reload" aria-label="Reload" onClick={() => nav("reload")}>
              <svg width="13" height="13" viewBox="0 0 16 16" aria-hidden="true">
                <path d="M13 8a5 5 0 1 1-1.6-3.7M13 2.5v3h-3" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
          )}
        </div>
        <div />
      </div>
      {data && tab && (
        <TabRow
          tabs={data.tabs.filter((t) => t.space === tab.space)}
          visible={visible}
          fresh={fresh}
          awake={awakeIds(data.tabs, visible)}
          onPick={pick}
          onClose={closeTab}
          onNew={() => addTab("")}
          onMenu={() => {}} // ponytail: right-click menu (Keep Awake, spaces) comes in a later task
        />
      )}
      <div className="browser-page" ref={page}>
        {error && <p className="browser-note">{error}</p>}
      </div>
    </div>
  );
}
