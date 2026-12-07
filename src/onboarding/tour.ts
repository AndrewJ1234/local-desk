import { keyFor } from "../shell/appActions";
import type { WorkspaceId } from "../workspaces";

export interface TourStep {
  title: string;
  body: string;
  /** CSS selector of the element to point at. */
  anchor: string;
  workspace?: WorkspaceId;
}

export const TOUR_STEPS: TourStep[] = [
  {
    title: "Workspaces",
    body: `Six workspaces: Browser, Today, Code, Notes, Habits, Finance. Switch with ${keyFor("ws-1")}–${keyFor("ws-6")}.`,
    anchor: ".workspace-tabs",
  },
  {
    title: "Command palette",
    body: `Press ${keyFor("palette")} to run any command or jump anywhere.`,
    anchor: ".workspace-tabs",
  },
  {
    title: "Sidebar",
    body: `Projects, notes and tabs live here. Show or hide it with ${keyFor("sidebar")}.`,
    anchor: ".sidebar",
  },
  {
    title: "Editor and terminal",
    body: `Files open as tabs. Toggle the terminal under them with ${keyFor("toggle-terminal")}.`,
    anchor: ".workspace.active .dv-tabs-and-actions-container",
    workspace: "code",
  },
  {
    title: "Settings and themes",
    body: `Open Settings with ${keyFor("settings")} to pick a theme and tune the app.`,
    anchor: ".workspace-settings",
  },
];

const GAP = 8, MARGIN = 12;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(v, hi));

/** Popover position: below the target, flipped above if it would overflow; centered if no target. */
export function placeFor(
  target: DOMRect | null,
  pop: { w: number; h: number },
  view: { w: number; h: number },
): { top: number; left: number } {
  if (!target) return { top: 64, left: Math.round((view.w - pop.w) / 2) };
  let top = target.bottom + GAP;
  if (top + pop.h > view.h - MARGIN) top = target.top - GAP - pop.h;
  return {
    top: clamp(top, MARGIN, view.h - pop.h - MARGIN),
    left: clamp(target.left, MARGIN, view.w - pop.w - MARGIN),
  };
}

export const startTour = () => window.dispatchEvent(new Event("tour:start"));

const ESC_IGNORE = 'input, textarea, [contenteditable="true"], [role="menu"], [role="dialog"]:not(.tour-pop)';
/** Esc skips the tour unless something else already owns that key press. */
export const escSkips = (target: { closest(s: string): unknown } | null, defaultPrevented: boolean): boolean =>
  !defaultPrevented && !target?.closest(ESC_IGNORE);
