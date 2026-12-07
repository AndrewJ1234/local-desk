import { describe, expect, it } from "vitest";
import { findTheme } from "../theme/themes";
import { DARK, PINK, terminalTheme } from "./terminalTheme";

const base = (id: Parameters<typeof findTheme>[0]) => findTheme(id)!.base;

describe("terminalTheme", () => {
  it("keeps Dark and Pink exactly", () => {
    expect(terminalTheme("dark", null, base("dark"))).toEqual(DARK);
    expect(terminalTheme("pink", null, base("pink"))).toEqual(PINK);
  });

  it("light themes borrow the Pink ANSI colors", () => {
    const t = terminalTheme("solarized-light", null, base("solarized-light"));
    expect(t.red).toBe("#cd3131");
    expect(t.background).toBe("#fdf6e3");
  });

  it("dark themes borrow the Dark ANSI colors", () => {
    const t = terminalTheme("nord", null, base("nord"));
    expect(t.red).toBe(DARK.red);
    expect(t.background).toBe("#2e3440");
  });
});
