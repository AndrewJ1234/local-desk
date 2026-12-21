// Thin trend line (mockup v6): 2 px line, dashed average with its number, only the latest
// point drawn at rest; hovering shows one dot and the exact value. No other dots.
import { useState } from "react";

const W = 200;
const H = 44;
const P = 6;

export function LineGraph(props: {
  points: { label: string; value: number }[];
  /** Absent: no average line or label. */
  avg?: number;
  /** Last period, same length as `points`: drawn first as a dashed neutral line on the same scale. */
  prev?: number[];
  color: string;
  unit: string;
  label: string;
}) {
  const { points, avg, prev, color, unit } = props;
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(1, avg ?? 0, ...(prev ?? []), ...points.map((p) => p.value)) * 1.1;
  const x = (i: number) => P + (i * (W - 2 * P)) / Math.max(points.length - 1, 1);
  const y = (v: number) => H - P - (v / max) * (H - 2 * P);
  const path = (vs: number[]) => vs.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  const d = path(points.map((p) => p.value));
  const last = points.length - 1;
  const fmt = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(1));

  const onMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const px = e.clientX - e.currentTarget.getBoundingClientRect().left;
    let best = 0;
    points.forEach((_, i) => {
      if (Math.abs(x(i) - px) < Math.abs(x(best) - px)) best = i;
    });
    setHover(best);
  };

  return (
    <div className="line-graph">
      <svg
        width={W}
        height={H}
        role="img"
        aria-label={props.label}
        onMouseMove={onMove}
        onMouseLeave={() => setHover(null)}
      >
        {prev && (
          <path d={path(prev)} fill="none" style={{ stroke: "var(--border-strong)" }} strokeWidth={1.5} strokeDasharray="3 3" />
        )}
        {avg !== undefined && <line x1={P} x2={W - P} y1={y(avg)} y2={y(avg)} className="line-graph-avg" />}
        <path d={d} fill="none" style={{ stroke: color }} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
        {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={0} y2={H} className="line-graph-guide" />}
        {(() => {
          const i = hover ?? last;
          return <circle cx={x(i)} cy={y(points[i].value)} r={4} style={{ fill: color }} className="line-graph-dot" />;
        })()}
      </svg>
      {avg !== undefined && <span className="line-graph-avg-label">avg {fmt(Math.round(avg * 10) / 10)}</span>}
      {hover !== null && (
        <div className="line-graph-tip" style={{ left: x(hover) }}>
          <b>
            {fmt(points[hover].value)} {unit}
          </b>{" "}
          <span>· {points[hover].label}</span>
        </div>
      )}
    </div>
  );
}
