const MARGIN = 8;
const GAP = 4;

type Rect = { left: number; top: number; right: number; bottom: number };

/** Where a dropdown of size w×h goes for a button at `at`, inside a vw×vh window: under the
 *  button and left-aligned; right-aligned to it if that runs off the right; above it if no room below. */
export function menuPlace(at: Rect, w: number, h: number, vw: number, vh: number): { left: number; top: number } {
  const left = at.left + w <= vw - MARGIN ? at.left : at.right - w;
  const top = at.bottom + GAP + h <= vh - MARGIN ? at.bottom + GAP : at.top - GAP - h;
  return { left: Math.max(MARGIN, left), top: Math.max(MARGIN, top) };
}
