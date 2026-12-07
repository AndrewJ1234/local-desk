import { expect, test } from "vitest";
// @ts-expect-error no @types/node
import { readFileSync } from "node:fs";

const html: string = readFileSync(new URL("./index.html", import.meta.url), "utf8");
const css: string = readFileSync(new URL("./style.css", import.meta.url), "utf8");

test("no external resources", () => {
  expect(html).not.toMatch(/<script\b[^>]*\bsrc=/i);
  expect(html + css).not.toMatch(/(src|srcset|href|action)=["']?(https?:)?\/\/(?!github\.com\/AndrewJ1234\/local-desk["'\/>\s])/i);
  expect(css).not.toMatch(/@import|url\(\s*["']?(https?:)?\/\//i);
});
test("feature rows use the app's real shortcuts", () => {
  for (const k of ["⌘K", "⌘P", "⌃`", "⌘⇧N", "⌥Space"]) expect(html).toContain(k);
});
test("four scenes on one 16s loop", () => {
  for (const s of ["s1", "s2", "s3", "s4"]) expect(html).toContain(`scene ${s}`);
  expect(css).toMatch(/16s/);
});
test("reduced motion shows first scene only", () => {
  const block = css.slice(css.indexOf("prefers-reduced-motion"));
  expect(block).toMatch(/animation:\s*none/);
  expect(block).toMatch(/\.s1[^{]*\{[^}]*opacity:\s*1/);
});
test("download, build-from-source and issue links point at the repo", () => {
  const repo = "https://github.com/AndrewJ1234/local-desk";
  expect(html).toContain(`${repo}/releases/latest/download/local-desk-mac-arm64.dmg`);
  expect(html).toContain(`${repo}/blob/main/README.md#run-it`);
  expect(html).toContain(`${repo}/issues/new/choose`);
});
