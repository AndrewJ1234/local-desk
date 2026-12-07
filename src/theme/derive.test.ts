import { describe, expect, it } from "vitest";
import { contrast, deriveTokens, isLight, mix } from "./derive";
import { THEMES, findTheme, themeLabel } from "./themes";

const IDS = [
  "dark", "light", "pink", "neon-night", "harbor-lights", "sunny-room", "ember", "deep-sea", "paper",
  "dracula", "nord", "tokyo-night", "catppuccin-mocha", "catppuccin-latte", "github-dark", "one-dark",
  "solarized-light", "gruvbox-dark",
];
const LIGHT = ["light", "sunny-room", "paper", "catppuccin-latte", "solarized-light", "pink"];

// vitest blanks CSS imports, and @types/node is not installed: load fs via a non-literal specifier.
const fs = await import(/* @vite-ignore */ ["node", "fs"].join(":"));
const css: string = fs.readFileSync("src/styles.css", "utf8");

function rootTokens(): string[] {
  const block = css.slice(css.indexOf(":root {"));
  const all = [...block.matchAll(/^\s*(--[\w-]+):/gm)].map((m) => m[1]);
  return all.slice(all.indexOf("--bg"), all.indexOf("--syn-invalid") + 1);
}

const get = (id: string) => findTheme(id)!.base;

describe("themes", () => {
  it("has the 18 ids in order, unique", () => {
    expect(THEMES.map((t) => t.id)).toEqual(IDS);
    expect(new Set(IDS).size).toBe(18);
  });
  it("text on bg is readable", () => {
    for (const t of THEMES) expect(contrast(t.base.text, t.base.bg)).toBeGreaterThanOrEqual(4.5);
  });
  it("isLight matches the light list", () => {
    expect(THEMES.filter((t) => isLight(t.base.bg)).map((t) => t.id)).toEqual(
      IDS.filter((i) => LIGHT.includes(i)),
    );
  });
  it("faint and muted are readable on the sidebar in every theme", () => {
    for (const t of THEMES) {
      const d = deriveTokens(t.base, t.second);
      expect(contrast(d["--faint"], t.base.side), t.id + " faint").toBeGreaterThanOrEqual(4.5);
      expect(contrast(d["--muted"], t.base.side), t.id + " muted").toBeGreaterThanOrEqual(4.5);
    }
  });
  it("every theme has a hex second distinct from raised", () => {
    for (const t of THEMES) {
      expect(t.second).toMatch(/^#[0-9a-f]{6}$/);
      expect(t.second).not.toBe(t.base.raised);
    }
  });
  it("findTheme returns undefined for unknown", () => {
    expect(findTheme("nope")).toBeUndefined();
  });
});

describe("deriveTokens", () => {
  it("covers every :root token in order", () => {
    expect(Object.keys(deriveTokens(get("dark"), "#211c29"))).toEqual(rootTokens());
    expect(Object.keys(deriveTokens(get("pink"), "#fdeef3"))).toEqual(rootTokens());
  });
  it("nord", () => {
    const t = deriveTokens(get("nord"), "#36433d");
    expect(t["--second"]).toBe("#36433d");
    expect(t["--bg"]).toBe("#2e3440");
    expect(t["--syn-keyword"]).toBe("#81a1c1");
    expect(t["--tint"]).toBe("255, 255, 255");
  });
  it("light", () => {
    const t = deriveTokens(get("light"), "#f5f0e6");
    expect(t["--tint"]).toBe("0, 0, 0");
    expect(contrast(t["--on-accent"], t["--accent"])).toBeGreaterThanOrEqual(3);
  });
  it("mix", () => {
    expect(mix("#000000", "#ffffff", 0.5)).toBe("#808080");
  });
});

describe("themeLabel", () => {
  it("marks a customized theme", () => {
    expect(themeLabel("nord", true)).toBe("Nord (custom)");
    expect(themeLabel("nord", false)).toBe("Nord");
  });
});
