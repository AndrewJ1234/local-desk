import { useEffect, useRef, useState } from "react";
import {
  browserClose, browserFocusMain, browserVisible,
  browserData,
  browserGo,
  browserAdblockSite,
  browserNav,
  browserFolderDelete,
  browserFolderRename,
  browserOpen,
  browserPageDelete,
  browserSave,
  browserPlace,
  browserSpaceAdd,
  browserSpaceDelete,
  browserSpaceRename,
  browserTabAdd,
  browserTabDelete,
  browserTabKeep,
  browserTabSeen,
  notesWithText,
  onIndexChanged,
  onBrowserPage,
  onBrowserStart,
  onBrowserBlocked,
  onBrowserInsecure,
  browserAllowSite,
  browserAllowHttp,
  type BrowserBlocked,
  onMenuBrowser,
  type Rect,
} from "../lib/api";
import { TabRow } from "./TabRow";
import { Toast } from "./Toast";
import { throwawayIds } from "./cleanup";
import { SpaceBox } from "./SpaceBox";
import { SaveBox } from "./SaveBox";
import { addedId, badgeText, foldersWith, noteLine, noteSearchText, saveKeyTarget, sansFragment, spaceFolders } from "./folders";
import { FolderCards } from "./FolderCards";
import { PopMenu } from "../shell/PopMenu";
import { FoldersPop } from "./FoldersPop";
import { cardMenu, sealMenu, spaceItems, tabMenu, type CardTarget, type FolderAct, type SpaceAct, type TabAct } from "./menus";
import { SPACE_COLORS, activeSpaceId, syncPlan, visibleTabId, type BrowserData, type SpaceColor, type Tab } from "./tabs";
import { awakeWithPrivate, cleanupInput, isPrivate, nextAfterClose, nextPrivateId, paletteEntries, withPrivate } from "./privateTabs";
import { displayAddress, hostOf, sealOf } from "./address";
import { openInBrowser, takePendingUrl } from "./open";
import { setBrowserActions, setBrowserEntries } from "./store";
import { basename } from "../shell/panes";
import { on } from "../lib/events";
import { NotePicker } from "./NotePicker";
import { BlockedPage, type Stop } from "./BlockedPage";
import { NoteBeside } from "./NoteBeside";
import { NewTabHome } from "./NewTabHome";
import { NOTE_DEFAULT, clampNoteWidth } from "./noteWidth";
import { flushThen } from "./flush";
import { toPoints } from "../shell/zoom";
import type { NoteEditorHandle } from "../notes/NoteEditor";

function stored(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function store(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* private mode: the panel just forgets */
  }
}

function rectOf(el: HTMLElement): Rect {
  const r = el.getBoundingClientRect();
  return { x: toPoints(r.left), y: toPoints(r.top), w: toPoints(r.width), h: toPoints(r.height) };
}

function typing(el: Element | null): boolean {
  return el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || (el as HTMLElement | null)?.isContentEditable === true;
}

function Seal({ url, onClick }: { url: string; onClick(): void }) {
  const seal = sealOf(url);
  if (seal === "secure")
    return (
      <button className="browser-seal secure" title="Secure connection" aria-label="Connection and ad blocking" onClick={onClick}>
        <svg width="13" height="13" viewBox="0 0 16 16" aria-label="Secure connection">
          <path d="M8 1.5l1.6 1.2 2-.1.6 1.9 1.6 1.2-.7 1.9.7 1.9-1.6 1.2-.6 1.9-2-.1L8 14.5l-1.6-1.2-2 .1-.6-1.9-1.6-1.2.7-1.9-.7-1.9 1.6-1.2.6-1.9 2 .1z" fill="currentColor" opacity=".22" />
          <path d="M5.3 8.2l1.8 1.8 3.6-3.8" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
    );
  if (seal === "insecure")
    return (
      <button className="browser-seal insecure" title="This page does not use https" aria-label="Connection and ad blocking" onClick={onClick}>
        <svg width="13" height="13" viewBox="0 0 16 16" aria-hidden="true">
          <path d="M8 2.2l6.2 11H1.8z" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
          <path d="M8 6.5v3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          <circle cx="8" cy="11.4" r=".8" fill="currentColor" />
        </svg>
        Not Secure
      </button>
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
  const [notePath, setNotePath] = useState(() => stored("browserNotePath") ?? "");
  const [noteOpen, setNoteOpen] = useState(() => stored("browserNoteOpen") === "1" && !!stored("browserNotePath"));
  const [noteWidth, setNoteWidth] = useState(() => {
    const n = Number(stored("browserNoteWidth"));
    return n >= 240 ? n : NOTE_DEFAULT;
  });
  const [picking, setPicking] = useState(false);
  const noteRef = useRef<NoteEditorHandle | null>(null);
  const [noteReady, setNoteReady] = useState(false);
  const [visible, setVisible] = useState(-1);
  const [fresh, setFresh] = useState<number>();
  const [text, setText] = useState("");
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [box, setBox] = useState<"new" | "rename" | null>(null);
  const [saving, setSaving] = useState(false);
  const [boxError, setBoxError] = useState<string | null>(null);
  const [toast, setToast] = useState<{ id: number; text: string; undo?: () => void } | null>(null);
  const say = (text: string, undo?: () => void) => setToast({ id: Date.now(), text, undo });

  // All webview work runs one step at a time, so fast clicks cannot open a view twice.
  // `data`, `visible` and `open` are only written inside the chain; the refs hold the latest values.
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const dataRef = useRef<BrowserData | null>(null);
  const visibleRef = useRef(-1);
  // Private tabs live only here, in memory. `data` is exactly what Rust stored; `view` adds the private tabs.
  const [priv, setPriv] = useState<Tab[]>([]);
  const privRef = useRef<Tab[]>([]);
  const setPrivate = (next: Tab[]) => {
    privRef.current = next;
    setPriv(next);
  };
  const viewOf = (d: BrowserData) => withPrivate(d, privRef.current);
  const open = useRef(new Set<number>());
  // Mirror of `open` for the tab tiles: a tab is awake when its webview is really open.
  useEffect(() => {
    if (!picking) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && closePicker();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [picking, notePath]);
  const rowRef = useRef<HTMLDivElement>(null);
  // Keep the panel at most 60 % of the row, on load and when the window changes size.
  useEffect(() => {
    const row = rowRef.current;
    if (!row) return;
    const fit = () => setNoteWidth((w) => clampNoteWidth(w, row.getBoundingClientRect().width));
    const ro = new ResizeObserver(fit);
    ro.observe(row);
    return () => ro.disconnect();
  }, []);
  const showNote = (open: boolean) => {
    setNoteOpen(open);
    store("browserNoteOpen", open ? "1" : "0");
  };
  // Typed text is saved first. If it cannot be saved ("Changed on disk" or a write error),
  // the editor shows its own banner or error and the current note stays open.
  const guarded = (next: () => void) => flushThen(noteRef.current, next);
  const toggleNote = () => {
    if (noteOpen) void guarded(() => showNote(false));
    else {
      showNote(true);
      if (!notePath) setPicking(true);
    }
  };
  const setNote = (path: string) =>
    void guarded(() => {
      setNotePath(path);
      store("browserNotePath", path);
    });
  // Opens the panel on a note; unsaved text in the current note is saved first.
  const openBeside = (path: string) =>
    void guarded(() => {
      setNotePath(path);
      store("browserNotePath", path);
      showNote(true);
    });
  const closePicker = () => {
    setPicking(false);
    if (!notePath) showNote(false);
  };
  const [openIds, setOpenIds] = useState<Set<number>>(new Set());
  const run = (fn: () => Promise<unknown>) => {
    queue.current = queue.current.then(fn).catch((e) => setError(String(e)));
  };

  const view = data && withPrivate(data, priv);
  const tab = view?.tabs.find((t) => t.id === visible);
  const visPrivate = isPrivate(visible);
  const visibleSpace = tab?.space ?? -1;
  const url = tab?.url ?? "";
  const urlRef = useRef(url);
  urlRef.current = url;
  // Notes that link to the visible page. A reply for an older page is dropped.
  const [noteHits, setNoteHits] = useState<string[]>([]);
  const refreshHits = (u: string) => {
    // A private page is never looked up in the notes.
    if (u === "" || isPrivate(visibleRef.current)) return setNoteHits([]);
    const clean = sansFragment(u);
    const text = noteSearchText(u);
    (text === null ? Promise.resolve([] as string[]) : notesWithText(text).catch(() => [] as string[])).then(
      (r) => sansFragment(urlRef.current) === clean && setNoteHits(r),
    );
  };
  useEffect(() => refreshHits(url), [url, visible]);
  // Tell Rust which tab is visible (stored or private, even blank) so screen time knows; none on unmount.
  useEffect(() => {
    void browserVisible(visible >= 0 ? visible : null).catch(() => {});
  }, [visible]);
  useEffect(() => () => void browserVisible(null).catch(() => {}), []);
  // The notes index updates after the file watcher's sync (also at app start), then this fires.
  useEffect(() => {
    const p = onIndexChanged(() => refreshHits(urlRef.current));
    return () => void p.then((u) => u());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [spaceAt, setSpaceAt] = useState<DOMRect | null>(null);
  // Folders pop-up: from the toolbar button (this space's folders) or the badge (folders holding this page).
  const [foldersAt, setFoldersAt] = useState<{ at: DOMRect; badge: boolean } | null>(null);
  // The page draws above the DOM, so it hides while the space or folders menu is open.
  // Tabs refused a known bad site, by tab id: the block page shows instead of the page.
  // Cleared when the tab's webview opens again, navigates, or goes back to the new tab page; a
  // closed tab's entry stays unseen until its id opens again.
  type Stopped = Omit<BrowserBlocked, "threat"> & { stop: Stop };
  const [blocked, setBlocked] = useState<Record<number, Stopped>>({});
  const unblock = (id: number) => setBlocked(({ [id]: _, ...rest }) => rest);
  const blockHere = openIds.has(visible) ? blocked[visible] : undefined;
  const shown =
    active && !covered && box === null && !saving && !picking && spaceAt === null && foldersAt === null && !blockHere;
  const shownRef = useRef(shown);
  shownRef.current = shown;
  const activeRef = useRef(active);
  activeRef.current = active;

  // Makes `vis` the visible tab, then closes webviews that should sleep and opens the visible one.
  const apply = async (next: BrowserData, vis: number) => {
    const prev = visibleRef.current;
    // The tab being left counts as seen now; then `vis` is seen last, so it stays the newest.
    const v0 = viewOf(next);
    if (prev !== vis && v0.tabs.some((x) => x.id === prev) && v0.tabs.some((x) => x.id === vis)) {
      // A private id never reaches a stored-tab command.
      if (!isPrivate(prev)) await browserTabSeen(prev);
      if (!isPrivate(vis)) next = await browserTabSeen(vis);
    }
    dataRef.current = next;
    visibleRef.current = vis;
    setData(next);
    setVisible(vis);
    const v = viewOf(next);
    const t = v.tabs.find((x) => x.id === vis);
    if (!t) return;
    if (prev !== vis && open.current.has(prev)) await browserPlace(prev, null);
    // Private tabs are always awake; they do not take a "recent" place from the stored tabs.
    const awake = awakeWithPrivate(next.tabs, privRef.current, vis);
    const plan = syncPlan(open.current, awake, t);
    for (const id of plan.close) {
      await browserClose(id);
      open.current.delete(id);
    }
    if (plan.open !== null) {
      unblock(plan.open);
      await browserOpen(plan.open, t.url, rectOf(page.current!));
      open.current.add(plan.open);
      if (!shownRef.current) await browserPlace(plan.open, null);
    }
    setOpenIds(new Set(open.current));
  };

  const switchTo = async (id: number) => {
    setFresh(undefined);
    if (id === visibleRef.current) return;
    if (isPrivate(id)) {
      setSaving(false);
      // Private: no stored command; its seen time is kept here.
      setPrivate(privRef.current.map((t) => (t.id === id ? { ...t, seen_ms: Date.now() } : t)));
      return apply(dataRef.current!, id);
    }
    await apply(await browserTabSeen(id), id);
  };
  const pick = (id: number) => run(() => switchTo(id));

  // Where a new stored tab goes: after the visible tab, or at the end of the space when that one is private.
  const storedAt = (d: BrowserData, cur: Tab) => {
    const mates = d.tabs.filter((t) => t.space === cur.space);
    return isPrivate(cur.id) ? mates.length : mates.findIndex((t) => t.id === cur.id) + 1;
  };

  const newPrivateTab = () =>
    run(async () => {
      const d0 = dataRef.current;
      if (!d0) return;
      const cur = viewOf(d0).tabs.find((t) => t.id === visibleRef.current)!;
      const id = nextPrivateId(privRef.current);
      setPrivate([...privRef.current, { id, space: cur.space, url: "", title: "", seen_ms: Date.now(), keep_awake: false }]);
      setFresh(id);
      await apply(d0, id);
    });

  // The palette reads these. Latest closure wins.
  useEffect(() => {
    if (data) setBrowserEntries(paletteEntries(data, priv));
  }, [data, priv]);
  useEffect(() => {
    setBrowserActions({ show: (id) => void pick(id), open: openInBrowser, newPrivate: () => void newPrivateTab() });
  });

  const addTab = (url: string) =>
    run(async () => {
      const d0 = dataRef.current!;
      const cur = viewOf(d0).tabs.find((t) => t.id === visibleRef.current)!;
      const at = storedAt(d0, cur);
      const d1 = await browserTabAdd(cur.space, at, url);
      const known = new Set(d0.tabs.map((t) => t.id));
      const id = d1.tabs.find((t) => !known.has(t.id))!.id;
      setFresh(id);
      await apply(d1, id);
    });

  type Closed = { space: number; at: number; url: string };
  const closedOf = (d: BrowserData, ids: number[]): Closed[] =>
    d.tabs.flatMap((t) =>
      ids.includes(t.id)
        ? [{ space: t.space, at: d.tabs.filter((x) => x.space === t.space).findIndex((x) => x.id === t.id), url: t.url }]
        : [],
    );
  // Re-adds closed tabs at their old places (ascending, so earlier places stay right); the last one shows.
  const reopen = (closed: Closed[]) =>
    run(async () => {
      let d = dataRef.current!;
      let last: number | undefined;
      let count = 0;
      for (const c of [...closed].sort((a, b) => a.at - b.at)) {
        if (!d.spaces.some((s) => s.id === c.space)) continue;
        const known = new Set(d.tabs.map((t) => t.id));
        d = await browserTabAdd(c.space, c.at, c.url);
        last = d.tabs.find((t) => !known.has(t.id))!.id;
        count++;
      }
      if (last === undefined) return;
      // Several restored tabs leave the current tab in place; it must stay the newest seen tab.
      if (count > 1 && d.tabs.some((t) => t.id === visibleRef.current)) d = await browserTabSeen(visibleRef.current);
      dataRef.current = d;
      setData(d);
      // One restored tab shows.
      if (count === 1) await switchTo(last);
    });

  // Closes a private tab: its webview and its entry here. No stored command, no Undo.
  const closePrivate = async (id: number) => {
    setPrivate(privRef.current.filter((x) => x.id !== id));
    if (open.current.has(id)) await browserClose(id);
    open.current.delete(id);
  };

  const closeTab = (id: number) =>
    run(async () => {
      const d0 = dataRef.current!;
      if (isPrivate(id)) {
        const v = viewOf(d0);
        const t = v.tabs.find((x) => x.id === id);
        if (!t) return;
        const next = nextAfterClose(v.tabs, id);
        await closePrivate(id);
        if (id !== visibleRef.current) return apply(d0, visibleRef.current);
        if (!next) return apply(d0, visibleTabId(d0, t.space));
        return switchTo(next.id);
      }
      const t = d0.tabs.find((x) => x.id === id);
      if (!t) return;
      const mates = d0.tabs.filter((x) => x.space === t.space);
      const i = mates.findIndex((x) => x.id === id);
      const closed = closedOf(d0, [id]);
      const d1 = await browserTabDelete(id);
      say("Closed tab", () => reopen(closed));
      open.current.delete(id);
      if (id !== visibleRef.current) return apply(d1, visibleRef.current);
      const next = mates[i + 1] ?? mates[i - 1];
      // Closing the space's only tab: the db added a new empty one, which is already the newest.
      if (!next) return apply(d1, visibleTabId(d1, t.space));
      return apply(await browserTabSeen(next.id), next.id);
    });

  const duplicateTab = (id: number) =>
    run(async () => {
      const d0 = dataRef.current!;
      if (isPrivate(id)) {
        const t = privRef.current.find((x) => x.id === id);
        if (!t) return;
        const nid = nextPrivateId(privRef.current);
        const i = privRef.current.findIndex((x) => x.id === id);
        const copy = { ...t, id: nid, seen_ms: Date.now() };
        setPrivate([...privRef.current.slice(0, i + 1), copy, ...privRef.current.slice(i + 1)]);
        setFresh(nid);
        return apply(d0, nid);
      }
      const t = d0.tabs.find((x) => x.id === id);
      if (!t) return;
      const at = d0.tabs.filter((x) => x.space === t.space).findIndex((x) => x.id === id) + 1;
      const d1 = await browserTabAdd(t.space, at, t.url);
      const known = new Set(d0.tabs.map((x) => x.id));
      const nid = d1.tabs.find((x) => !known.has(x.id))!.id;
      setFresh(nid);
      await apply(d1, nid);
    });

  const closeOthers = (id: number) =>
    run(async () => {
      let d = dataRef.current!;
      const t = viewOf(d).tabs.find((x) => x.id === id);
      if (!t) return;
      const others = d.tabs.filter((x) => x.space === t.space && x.id !== id);
      const closed = closedOf(d, others.map((o) => o.id));
      for (const o of others) {
        d = await browserTabDelete(o.id);
        open.current.delete(o.id);
      }
      // Private others close too, without Undo.
      const privOthers = privRef.current.filter((x) => x.space === t.space && x.id !== id);
      for (const p of privOthers) await closePrivate(p.id);
      const n = others.length + privOthers.length;
      // Undo restores stored tabs only; private tabs leave nothing to restore.
      const text = n === 1 ? "Closed tab" : `Closed ${n} tabs`;
      if (n) say(privOthers.length && others.length ? `${text} (private tabs are not restored)` : text, others.length ? () => reopen(closed) : undefined);
      setFresh(undefined);
      await apply(isPrivate(id) ? d : await browserTabSeen(id), id);
    });

  const onTabMenu = async (id: number) => {
    const t = viewOf(dataRef.current!).tabs.find((x) => x.id === id);
    if (!t) return;
    await tabMenu(t, (a: TabAct) => {
      if (isPrivate(id) && (a === "keep" || a === "save")) return; // never offered; never run
      if (a === "keep")
        run(async () => {
          const cur = dataRef.current?.tabs.find((x) => x.id === id);
          if (cur) await apply(await browserTabKeep(id, !cur.keep_awake), visibleRef.current);
        });
      else if (a === "save")
        run(async () => {
          await switchTo(id);
          setBox(null);
          setSaving(true);
        });
      else if (a === "duplicate") duplicateTab(id);
      else if (a === "close") closeTab(id);
      else closeOthers(id);
    });
  };

  const onSpaceAct = async (a: SpaceAct) => {
    const d = dataRef.current;
    if (!d) return;
    if (a.kind === "switch")
      run(async () => {
        const cur = dataRef.current;
        if (cur) await switchTo(visibleTabId(viewOf(cur), a.id));
      });
    else if (a.kind === "new" || a.kind === "rename") {
      setBoxError(null);
      setSaving(false);
      setBox(a.kind);
    } else {
      const sp = d.spaces.find((s) => s.id === visibleSpace);
      if (!sp) return;
      const n = viewOf(d).tabs.filter((t) => t.space === sp.id).length;
      const { ask } = await import("@tauri-apps/plugin-dialog");
      const ok = await ask(`Delete “${sp.name}”? Its ${n} ${n === 1 ? "tab is" : "tabs are"} closed. Logins stay.`, {
        kind: "warning",
        okLabel: "Delete",
      });
      if (ok) deleteSpace(sp.id);
    }
  };

  const deleteSpace = (id: number) =>
    run(async () => {
      const d0 = dataRef.current!;
      for (const t of d0.tabs) if (t.space === id) open.current.delete(t.id);
      for (const p of privRef.current.filter((x) => x.space === id)) await closePrivate(p.id);
      const d1 = await browserSpaceDelete(id);
      const vis = viewOf(d1).tabs.some((t) => t.id === visibleRef.current)
        ? visibleRef.current
        : visibleTabId(viewOf(d1), activeSpaceId(d1));
      setFresh(undefined);
      await apply(d1, vis);
    });

  // Errors go into the box, not the page note.
  const boxDone = (name: string, color: SpaceColor) =>
    run(async () => {
      try {
        if (box === "rename") {
          await apply(await browserSpaceRename(visibleSpace, name), visibleRef.current);
        } else {
          const d1 = await browserSpaceAdd(name, color);
          setFresh(undefined);
          await apply(d1, visibleTabId(d1, activeSpaceId(d1)));
        }
        setBox(null);
      } catch (e) {
        setBoxError(String(e));
      }
    });

  const openSave = () => {
    if (isPrivate(visibleRef.current)) return; // a private page is never saved
    const cur = dataRef.current?.tabs.find((t) => t.id === visibleRef.current);
    if (!cur || cur.url === "") return;
    setBox(null);
    setSaving((s) => !s);
  };

  // Adds the visible page as a line to the note beside; the tab stays. Resolves to an error sentence or null.
  const onSaveNote = async (thought: string): Promise<string | null> => {
    const h = noteRef.current;
    if (isPrivate(visibleRef.current)) return "A private page is not saved.";
    const t = dataRef.current?.tabs.find((x) => x.id === visibleRef.current);
    if (!h || !t) return "There is no note to save into.";
    try {
      const ins = h.append(noteLine(t.title, t.url, thought));
      if (!(await h.flush())) {
        h.remove(ins);
        return "The note could not be saved. See the note.";
      }
      setSaving(false);
      const name = basename(notePath).replace(/\.md$/, "");
      // Undo does nothing when another editor is open by then.
      say(`Added to ${name}`, () => {
        if (noteRef.current === h && h.remove(ins)) void h.save();
      });
      return null;
    } catch (e) {
      return String(e);
    }
  };

  // Saves the visible page and closes its tab. Resolves to an error sentence for the box, or null.
  const doSave = (to: { folder: number } | { name: string }, thought: string) =>
    new Promise<string | null>((resolve) =>
      run(async () => {
       try {
        const d0 = dataRef.current!;
        const id = visibleRef.current;
        if (isPrivate(id)) return resolve("A private page is not saved.");
        const t = d0.tabs.find((x) => x.id === id);
        if (!t) return resolve("There is no page to save.");
        const mates = d0.tabs.filter((x) => x.space === t.space);
        const i = mates.findIndex((x) => x.id === id);
        const closed = closedOf(d0, [id]);
        let d1: BrowserData;
        try {
          d1 = await browserSave(id, "folder" in to ? to.folder : null, "name" in to ? to.name : null, thought);
        } catch (e) {
          return resolve(String(e));
        }
        resolve(null);
        setSaving(false);
        const pageId = addedId(d0.pages, d1.pages);
        const newFolder = addedId(d0.folders, d1.folders);
        const folder = d1.folders.find((f) => f.id === d1.pages.find((p) => p.id === pageId)?.folder);
        say(`Saved to ${folder?.name ?? "folder"}`, () => {
          run(async () => {
            let d = pageId === undefined ? dataRef.current! : await browserPageDelete(pageId);
            if (newFolder !== undefined) d = await browserFolderDelete(newFolder);
            dataRef.current = d;
            setData(d);
          });
          reopen(closed);
        });
        open.current.delete(id);
        const next = mates[i + 1] ?? mates[i - 1];
        if (!next) return apply(d1, visibleTabId(d1, t.space));
        return apply(await browserTabSeen(next.id), next.id);
       } catch (e) {
        resolve(String(e)); // a no-op when already resolved: the box never stays busy
        throw e;
       }
      }),
    );

  const openAll = (folder: number) =>
    run(async () => {
      const d0 = dataRef.current!;
      const cur = viewOf(d0).tabs.find((t) => t.id === visibleRef.current)!;
      const at = storedAt(d0, cur);
      let d = d0;
      let first: number | undefined;
      let n = 0;
      for (const p of d0.pages.filter((x) => x.folder === folder)) {
        const known = new Set(d.tabs.map((t) => t.id));
        d = await browserTabAdd(cur.space, at + n++, p.url);
        first ??= d.tabs.find((t) => !known.has(t.id))!.id;
      }
      if (first === undefined) return;
      setFresh(undefined);
      await apply(d, first);
    });

  const onFolderAct = (a: FolderAct) =>
    a.kind === "open" ? addTab(a.url) : a.kind === "note" ? openBeside(a.path) : openAll(a.folder);

  // Card menus: Remove from Folder, Rename…, Delete Folder…
  const [renaming, setRenaming] = useState<number | null>(null);
  const [renameError, setRenameError] = useState<string | null>(null);
  useEffect(() => setRenaming(null), [visible, visibleSpace]);
  const onCardMenu = (t: CardTarget) =>
    void cardMenu(t, async (a) => {
      const d = dataRef.current;
      if (!d) return;
      if (a === "remove") run(async () => apply(await browserPageDelete(t.id), visibleRef.current));
      else if (a === "rename") {
        setRenameError(null);
        setRenaming(t.id);
      } else {
        const f = d.folders.find((x) => x.id === t.id);
        if (!f) return;
        const n = d.pages.filter((p) => p.folder === f.id).length;
        const { ask } = await import("@tauri-apps/plugin-dialog");
        const ok = await ask(`Delete “${f.name}”? Its ${n} ${n === 1 ? "page is" : "pages are"} removed.`, {
          kind: "warning",
          okLabel: "Delete",
        });
        if (ok) run(async () => apply(await browserFolderDelete(f.id), visibleRef.current));
      }
    });
  const renameFolder = (id: number, name: string) =>
    run(async () => {
      try {
        await apply(await browserFolderRename(id, name), visibleRef.current);
        setRenaming(null);
      } catch (e) {
        setRenameError(String(e));
      }
    });

  const nav = (action: "back" | "forward" | "reload") =>
    run(async () => {
      const id = visibleRef.current;
      unblock(id);
      if (open.current.has(id)) await browserNav(id, action);
    });

  // Enter in the address field: an empty (never opened) tab opens its webview, others navigate.
  const go = (input: string) =>
    run(async () => {
      const id = visibleRef.current;
      unblock(id);
      if (open.current.has(id)) {
        await browserGo(id, input);
      } else {
        await browserOpen(id, input, rectOf(page.current!));
        open.current.add(id);
        setOpenIds(new Set(open.current));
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

  // Hourly cleanup of throwaway tabs: once after the first load, then every hour.
  const loadedOnce = data !== null;
  useEffect(() => {
    if (!loadedOnce) return;
    const clean = () =>
      run(async () => {
        const d0 = dataRef.current;
        if (!d0) return;
        const ids = throwawayIds(cleanupInput(d0), visibleRef.current, Date.now());
        if (!ids.length) return;
        const closed = closedOf(d0, ids);
        let d1 = d0;
        for (const id of ids) {
          d1 = await browserTabDelete(id);
          open.current.delete(id);
        }
        await apply(d1, visibleRef.current);
        say(`Closed ${ids.length} throwaway ${ids.length === 1 ? "tab" : "tabs"}`, () => reopen(closed));
      });
    clean();
    const timer = setInterval(clean, 3_600_000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadedOnce]);

  useEffect(() => {
    const unlisten = onBrowserPage((p) => {
      if (isPrivate(p.id)) {
        // A private page only updates the in-memory list.
        setPrivate(privRef.current.map((t) => (t.id === p.id ? { ...t, url: p.url, title: p.title ?? t.title } : t)));
        return;
      }
      setData((d) =>
        d && { ...d, tabs: d.tabs.map((t) => (t.id === p.id ? { ...t, url: p.url, title: p.title ?? t.title } : t)) });
      dataRef.current &&= {
        ...dataRef.current,
        tabs: dataRef.current.tabs.map((t) => (t.id === p.id ? { ...t, url: p.url, title: p.title ?? t.title } : t)),
      };
    });
    return () => void unlisten.then((f) => f());
  }, []);

  useEffect(() => {
    const stopped = (s: Stopped) => setBlocked((m) => ({ ...m, [s.id]: s }));
    const unlisten = onBrowserBlocked(({ threat, ...b }) => stopped({ ...b, stop: threat }));
    // A failed main-frame load: the tab keeps the page it had, if any.
    const unlistenInsecure = onBrowserInsecure((b) => stopped({ ...b, stop: "insecure", first: true }));
    return () => {
      void unlisten.then((f) => f());
      void unlistenInsecure.then((f) => f());
    };
  }, []);

  // Block page "Go back": the refused load never started, so the tab still shows its page;
  // refused as the first page of an empty tab, it closes its blank webview and shows the new
  // tab page (a stored tab refused on waking keeps its blank webview and address).
  const leaveBlocked = (b: Stopped) =>
    run(async () => {
      const id = b.id;
      unblock(id);
      if (b.first && url === "" && open.current.has(id)) {
        await browserClose(id);
        open.current.delete(id);
        setOpenIds(new Set(open.current));
        await browserVisible(id);
      }
    });
  // "Open anyway": the first page opens; later the refused load may be an iframe, so the page
  // reloads with the site allowed (a refused link then works on the next click).
  const openAnyway = (b: Stopped) =>
    run(async () => {
      if (b.stop === "insecure") {
        unblock(b.id);
        return browserAllowHttp(b.id, b.url);
      }
      await browserAllowSite(hostOf(b.url) ?? "");
      if (b.first) go(b.url);
      else nav("reload");
    });

  // Back went past a tab's first page: close its webview so the new tab page shows, with an
  // undo for a stray swipe.
  useEffect(() => {
    const unlisten = onBrowserStart((id) =>
      run(async () => {
        unblock(id);
        const was = [...(dataRef.current?.tabs ?? []), ...privRef.current].find((t) => t.id === id)?.url ?? "";
        if (open.current.has(id)) await browserClose(id);
        open.current.delete(id);
        setOpenIds(new Set(open.current));
        // Closing the visible tab's webview drops it from screen time; it is still the visible tab.
        if (visibleRef.current === id) await browserVisible(id);
        const blank = <T extends { id: number; url: string }>(t: T) => (t.id === id ? { ...t, url: "", title: "" } : t);
        if (isPrivate(id)) setPrivate(privRef.current.map(blank));
        else {
          setData((d) => d && { ...d, tabs: d.tabs.map(blank) });
          dataRef.current &&= { ...dataRef.current, tabs: dataRef.current.tabs.map(blank) };
        }
        if (was !== "" && visibleRef.current === id) say("Back to the new tab page", () => go(was));
      }),
    );
    return () => void unlisten.then((f) => f());
    // eslint-disable-next-line react-hooks/exhaustive-deps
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

  // The field remounts with the visible tab; a removed field may never fire onBlur.
  useEffect(() => {
    setError(null);
    setEditing(false);
  }, [visible]);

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

  // Browser menu (⌘L, ⌘R, ⌘[, ⌘], ⌃1–⌃9 in the Spaces menu) and ⌘T / ⌘W: only while the Browser shows.
  useEffect(() => {
    const unlisten = onMenuBrowser((id) => {
      if (!activeRef.current) return;
      if (id === "save") {
        const t = saveKeyTarget(noteRef.current?.hasFocus() ?? false, urlRef.current !== "" && !isPrivate(visibleRef.current));
        if (t === "note") void noteRef.current?.save();
        else if (t === "box") openSave();
      } else if (id === "location") void browserFocusMain().catch(() => {}).then(() => field.current?.focus());
      else if (id === "reload" || id === "back" || id === "forward") nav(id);
      else if (id.startsWith("space-")) {
        const n = Number(id.slice(6)) - 1;
        run(async () => {
          const d = dataRef.current;
          if (d?.spaces[n]) await switchTo(visibleTabId(viewOf(d), d.spaces[n].id));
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
  const onSeal = () => {
    const host = hostOf(url);
    if (host === null) return;
    const blocking = !data?.adblock_off.includes(host);
    void sealMenu(sealOf(url) === "secure", blocking, (off) =>
      run(async () => {
        const d = await browserAdblockSite(host, off);
        dataRef.current = d;
        setData(d);
        if (open.current.has(visibleRef.current)) await browserNav(visibleRef.current, "reload");
      }),
    );
  };
  const currentSpace = data?.spaces.find((s) => s.id === visibleSpace);
  // Tabs get their own row above the toolbar (like Chrome): they always start at the left.
  const address = (
    <div className="browser-address" title={tab?.title}>
      {visPrivate && <span className="browser-private">Private</span>}
      {!editing && <Seal url={url} onClick={onSeal} />}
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
      {live && !editing && !visPrivate && data && badgeText(foldersWith(data, url), noteHits.length) !== "" && (
        <button
          className="browser-badge"
          onClick={(e) => setFoldersAt({ at: e.currentTarget.getBoundingClientRect(), badge: true })}
        >
          {badgeText(foldersWith(data, url), noteHits.length)}
        </button>
      )}
      {live && (
        <button className="browser-icon small" title="Reload" aria-label="Reload" onClick={() => nav("reload")}>
          <svg width="13" height="13" viewBox="0 0 16 16" aria-hidden="true">
            <path d="M13 8a5 5 0 1 1-1.6-3.7M13 2.5v3h-3" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      )}
    </div>
  );
  return (
    <div className="browser">
      {view && tab && (
        <TabRow
          tabs={view.tabs.filter((t) => t.space === tab.space)}
          visible={visible}
          fresh={fresh}
          awake={new Set([...openIds, ...data.tabs.filter((t) => t.keep_awake).map((t) => t.id)])}
          onPick={pick}
          onClose={closeTab}
          onNew={() => addTab("")}
          onNewPrivate={newPrivateTab}
          onMenu={(id) => void onTabMenu(id)}
        />
      )}
      <div className="browser-toolbar">
        <div className="browser-nav">
          {data && currentSpace && (
            <button
              className={`space-btn${box || spaceAt ? " open" : ""}`}
              aria-label="Spaces"
              aria-haspopup="menu"
              aria-expanded={spaceAt !== null}
              onClick={(e) => setSpaceAt(e.currentTarget.getBoundingClientRect())}
            >
              <span className="space-dot" style={{ background: SPACE_COLORS[currentSpace.color] }} />
              {currentSpace.name}
              <svg width="9" height="9" viewBox="0 0 16 16" aria-hidden="true">
                <path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
          )}
          {foldersAt && data && (
            <FoldersPop
              at={foldersAt.at}
              title={foldersAt.badge ? "Saved in" : `Folders · ${currentSpace?.name ?? ""}`}
              folders={foldersAt.badge ? foldersWith(data, url) : spaceFolders(data, visibleSpace)}
              pages={data.pages}
              notes={foldersAt.badge ? noteHits : []}
              act={onFolderAct}
              onClose={() => setFoldersAt(null)}
            />
          )}
          {spaceAt && data && currentSpace && (
            <PopMenu at={spaceAt} items={spaceItems(data.spaces, visibleSpace, onSpaceAct)} onClose={() => setSpaceAt(null)} />
          )}
          <Chevron d="M10 3L5 8l5 5" label="Back" onClick={() => nav("back")} disabled={!live} />
          <Chevron d="M6 3l5 5-5 5" label="Forward" onClick={() => nav("forward")} disabled={!live} />
        </div>
        {address}
        <div className="browser-nav">
          <button className="browser-icon browser-save" title="Save to Folder (⌘S)" aria-label="Save to Folder" onClick={openSave} disabled={!live || visPrivate}>
            <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
              <path d="M8 1.8l1.9 3.9 4.3.6-3.1 3 .7 4.3L8 11.6l-3.8 2 .7-4.3-3.1-3 4.3-.6z" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
            </svg>
          </button>
          <button
            className="browser-icon browser-folders"
            title="Folders"
            aria-label="Folders"
            aria-expanded={foldersAt !== null && !foldersAt.badge}
            onClick={(e) => setFoldersAt({ at: e.currentTarget.getBoundingClientRect(), badge: false })}
          >
            <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden="true">
              <path d="M1.8 4.2c0-.8.6-1.4 1.4-1.4h3l1.5 1.6h5.1c.8 0 1.4.6 1.4 1.4v6c0 .8-.6 1.4-1.4 1.4H3.2c-.8 0-1.4-.6-1.4-1.4z" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
            </svg>
          </button>
          <button
            className={`browser-icon browser-notebtn${noteOpen ? " on" : ""}`}
            title="Note beside"
            aria-label="Note beside"
            aria-pressed={noteOpen}
            onClick={toggleNote}
          >
            <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden="true">
              <rect x="1.8" y="2.5" width="12.4" height="11" rx="1.6" fill="none" stroke="currentColor" strokeWidth="1.4" />
              <path d="M9.5 2.5v11" stroke="currentColor" strokeWidth="1.4" />
            </svg>
          </button>
        </div>
      </div>
      {toast && <Toast key={toast.id} text={toast.text} onUndo={toast.undo} onDone={() => setToast(null)} />}
      {box && currentSpace && (
        <SpaceBox
          key={`${box}-${visibleSpace}`}
          mode={box}
          defaultColor={(Object.keys(SPACE_COLORS) as SpaceColor[])[data!.spaces.length % 6]}
          name={box === "rename" ? currentSpace.name : ""}
          error={boxError}
          onDone={boxDone}
          onCancel={() => setBox(null)}
        />
      )}
      {saving && tab && data && (
        <SaveBox
          title={tab.title || displayAddress(tab.url)}
          folders={spaceFolders(data, tab.space)}
          pages={data.pages}
          onSave={doSave}
          note={noteOpen && notePath && noteReady ? { path: notePath, name: basename(notePath).replace(/\.md$/, "") } : undefined}
          onSaveNote={onSaveNote}
          onCancel={() => setSaving(false)}
        />
      )}
      <div className="browser-row" ref={rowRef}>
      <div className={`browser-page${data && tab && !live ? " has-cards" : ""}`} ref={page}>
        {blockHere && (
          <BlockedPage
            url={blockHere.url}
            stop={blockHere.stop}
            first={blockHere.first}
            onBack={() => leaveBlocked(blockHere)}
            onOpenAnyway={() => openAnyway(blockHere)}
          />
        )}
        {data && tab && !live && !blockHere && <NewTabHome key={tab.id} onGo={go} onOpenNew={addTab} />}
        {data && tab && !live && !blockHere && (
          <FolderCards
            space={currentSpace?.name ?? ""}
            folders={spaceFolders(data, visibleSpace)}
            pages={data.pages}
            onOpen={addTab}
            onOpenAll={openAll}
            onMenu={onCardMenu}
            renaming={renaming}
            renameError={renameError}
            onRename={renameFolder}
            onCancelRename={() => setRenaming(null)}
          />
        )}
        {error && <p className="browser-note">{error}</p>}
      </div>
      {noteOpen && notePath && (
        <NoteBeside
          path={notePath}
          width={noteWidth}
          onWidth={setNoteWidth}
          onWidthDone={(w) => store("browserNoteWidth", String(w))}
          onPick={() => setPicking(true)}
          onOpenNote={setNote}
          onReady={(h) => {
            noteRef.current = h;
            setNoteReady(h !== null);
          }}
        />
      )}
      </div>
      {picking && (
        <div className="palette-backdrop" onClick={closePicker}>
          <div className="palette note-pick" onClick={(e) => e.stopPropagation()}>
            <NotePicker
              onOpen={(path) => {
                setNote(path);
                setPicking(false);
              }}
            />
          </div>
        </div>
      )}
    </div>
  );
}
