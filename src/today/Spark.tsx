/** Tiny trend line under a glance value: no axes or dots, scales to the cell width. */
export function Spark({ values, accent }: { values: number[]; accent?: boolean }) {
  if (values.length < 2) return null;
  const min = Math.min(...values);
  const span = Math.max(...values) - min || 1;
  const pts = values.map((v, i) => `${(i * 100) / (values.length - 1)},${24 - ((v - min) / span) * 20}`).join(" ");
  return (
    <li className="glance-spark" aria-hidden>
      <svg viewBox="0 0 100 28" preserveAspectRatio="none">
        <polyline points={pts} className={accent ? "on" : undefined} />
      </svg>
    </li>
  );
}
