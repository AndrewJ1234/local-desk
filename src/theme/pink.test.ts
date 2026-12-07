import { describe, expect, it } from "vitest";
// vitest returns empty CSS for ?raw imports and @types/node is not installed,
// so load node:fs through a non-literal specifier (typed any).
const nodeFs = "node:fs";
const { readFileSync } = await import(/* @vite-ignore */ nodeFs);
const css: string = readFileSync(new URL("./pink.css", import.meta.url), "utf8");

function block(selector: string): string {
  const start = css.indexOf(`${selector} {`);
  if (start < 0) return "";
  return css.slice(start, css.indexOf("}", start));
}

describe("pink theme Today and Habits pages", () => {
  const today = block(':root[data-theme="pink"] :is(.today, .habits)');

  it("gives Today and Habits a teal accent", () => {
    expect(today).toContain("--accent: #1f9e8f;");
    expect(today).toContain("--ok: #1f9e8f;");
  });

  it("uses neutral text greys on Today", () => {
    expect(today).toContain("--text: #1d1d1f;");
    expect(today).toContain("--muted: #6e6e73;");
    expect(today).toContain("--faint: #8e8e93;");
    expect(today).toContain("--tint: 0, 0, 0;");
  });

  it("keeps pink to surfaces and hairlines", () => {
    expect(today).toContain("--raised: #fdeef3;");
    expect(today).toContain("--border: #f6d3df;");
    expect(today).toContain("--border-strong: #efbfd0;");
  });

  it("leaves the global Pink accent hot pink", () => {
    expect(block(':root[data-theme="pink"]')).toContain("--accent: #fd4674;");
  });
});

describe("pink theme panes", () => {
  it("gives every page a teal accent", () => {
    expect(block(':root[data-theme="pink"] .workspace')).toContain("--accent: #1f9e8f;");
  });

  it("puts the pane tab strip on the second color", () => {
    expect(block(':root[data-theme="pink"] .workspace .dockview-theme-dark')).toContain(
      "--dv-tabs-and-actions-container-background-color: var(--second);",
    );
  });
});
