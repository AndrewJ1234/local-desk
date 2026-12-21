// Editor and start-up preferences, kept in localStorage "prefs". setPrefs is the only writer.
import { emit } from "../lib/events";
import { isWorkspaceId, loadActiveWorkspace } from "../shell/layoutStore";
import type { WorkspaceId } from "../workspaces";

export interface Prefs {
  codeFont: number; // code editor and terminal, px
  noteFont: number; // notes, px
  tabWidth: 2 | 4 | 8;
  wrap: boolean; // wrap long lines in code (notes always wrap)
  openOn: "last" | WorkspaceId;
  newTab: "minimal" | "glance"; // what an empty browser tab shows
  reviewView: "compact" | "expanded"; // Weekly Review layout
}

export const DEFAULT_PREFS: Prefs = { codeFont: 13, noteFont: 15, tabWidth: 2, wrap: false, openOn: "last", newTab: "minimal", reviewView: "compact" };
export const FONT_SIZES = [11, 12, 13, 14, 15, 16, 18, 20];

const KEY = "prefs";
const font = (v: unknown) => typeof v === "number" && FONT_SIZES.includes(v);

export function loadPrefs(): Prefs {
  let raw: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    if (parsed && typeof parsed === "object") raw = parsed as Record<string, unknown>;
  } catch {
    // unreadable: defaults
  }
  const d = DEFAULT_PREFS;
  return {
    codeFont: font(raw.codeFont) ? (raw.codeFont as number) : d.codeFont,
    noteFont: font(raw.noteFont) ? (raw.noteFont as number) : d.noteFont,
    tabWidth: raw.tabWidth === 2 || raw.tabWidth === 4 || raw.tabWidth === 8 ? raw.tabWidth : d.tabWidth,
    wrap: typeof raw.wrap === "boolean" ? raw.wrap : d.wrap,
    openOn: raw.openOn === "last" || (typeof raw.openOn === "string" && isWorkspaceId(raw.openOn)) ? (raw.openOn as Prefs["openOn"]) : d.openOn,
    newTab: raw.newTab === "minimal" || raw.newTab === "glance" ? raw.newTab : d.newTab,
    reviewView: raw.reviewView === "compact" || raw.reviewView === "expanded" ? raw.reviewView : d.reviewView,
  };
}

/** Font sizes as CSS variables on the root (styles.css reads them). Call once at start-up. */
export function applyPrefs(p: Prefs = loadPrefs()): void {
  const root = document.documentElement.style;
  root.setProperty("--code-fs", `${p.codeFont}px`);
  root.setProperty("--note-fs", `${p.noteFont}px`);
}

export function setPrefs(patch: Partial<Prefs>): void {
  const next = { ...loadPrefs(), ...patch };
  localStorage.setItem(KEY, JSON.stringify(next));
  applyPrefs(next);
  emit("prefs-changed");
}

/** The workspace shown when the app opens. */
export function startWorkspace(): WorkspaceId {
  const { openOn } = loadPrefs();
  return openOn === "last" ? loadActiveWorkspace() : openOn;
}
