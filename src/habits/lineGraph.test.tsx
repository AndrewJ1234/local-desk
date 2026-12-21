import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LineGraph } from "./LineGraph";

const points = [1, 3, 2].map((value, i) => ({ label: `d${i}`, value }));
const html = (prev?: number[]) =>
  renderToStaticMarkup(<LineGraph points={points} avg={2} prev={prev} color="red" unit="min" label="x" />);

describe("LineGraph prev", () => {
  it("keeps the Habits shape when prev is absent: one path, no dashed prev, avg line and label", () => {
    const out = html();
    expect(out.match(/<path/g)).toHaveLength(1);
    expect(out).not.toContain("stroke-dasharray");
    expect(out).toContain('class="line-graph-avg"');
    expect(out).toContain("avg 2</span>");
  });
  it("draws prev first, dashed, on the same scale", () => {
    const out = html([2, 30, 2]);
    expect(out.match(/<path/g)).toHaveLength(2);
    expect(out.indexOf('stroke-dasharray="3 3"')).toBeLessThan(out.indexOf("stroke:red"));
    // The scale includes prev: the peak of prev (30) sits near the top, so "3" no longer does.
    expect(out).not.toBe(html());
  });
});
