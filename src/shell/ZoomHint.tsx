import { useEffect, useState } from "react";
import { on } from "../lib/events";
import { currentZoom } from "./zoom";

/** A small "110%" in the corner for a moment after each zoom change. */
export function ZoomHint() {
  const [pct, setPct] = useState<number | null>(null);
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined;
    const off = on("zoom-changed", () => {
      setPct(Math.round(currentZoom() * 100));
      clearTimeout(t);
      t = setTimeout(() => setPct(null), 1200);
    });
    return () => {
      off();
      clearTimeout(t);
    };
  }, []);
  return pct === null ? null : (
    <div className="zoom-hint" role="status">
      {pct}%
    </div>
  );
}
