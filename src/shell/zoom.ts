// App zoom: ⌘= / ⌘− step through browser-style levels, ⌘0 resets. The level is remembered.
import { setZoom } from "../lib/api";
import { emit } from "../lib/events";

const KEY = "zoom";
export const ZOOM_STEPS = [0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3];

/** The saved level if it is one of the steps, else 1. */
export function parseZoom(raw: string | null): number {
  const n = Number(raw);
  return ZOOM_STEPS.includes(n) ? n : 1;
}

/** The next step above (dir 1) or below (dir -1) `cur`; stays put at the ends. */
export function stepZoom(cur: number, dir: 1 | -1): number {
  const i = ZOOM_STEPS.findIndex((s) => s >= cur - 1e-9);
  const at = i < 0 ? ZOOM_STEPS.length - 1 : i;
  const exact = Math.abs(ZOOM_STEPS[at] - cur) < 1e-9;
  const next = dir === 1 ? (exact ? at + 1 : at) : at - 1;
  return ZOOM_STEPS[Math.max(0, Math.min(next, ZOOM_STEPS.length - 1))];
}

function saved(): number {
  try {
    return parseZoom(localStorage.getItem(KEY));
  } catch {
    return 1;
  }
}

let level = saved();
export const currentZoom = () => level;

function apply(next: number, announce: boolean): void {
  level = next;
  try {
    localStorage.setItem(KEY, String(next));
  } catch {
    // private mode: zoom still works for this session
  }
  void setZoom(next).catch(console.error);
  if (announce) emit("zoom-changed");
}

/** Re-applies the saved level at start-up (the webview itself starts at 100%). */
export const restoreZoom = () => {
  if (level !== 1) apply(level, false);
};
export const zoomBy = (dir: 1 | -1) => apply(stepZoom(level, dir), true);
export const zoomReset = () => apply(1, true);

/** CSS pixels (what the page measures) to window points (what native views use): page zoom scales them. */
export const toPoints = (css: number, zoom = level): number => css * zoom;
