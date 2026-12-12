import { beforeEach, describe, expect, it, vi } from "vitest";
import { findTheme } from "./themes";
import { initTheme, loadCustom, loadScene, setCustom, setScene, setTheme, loadTheme } from "./theme";

let style: Map<string, string>;
let onStorage: (e: { key: string }) => void;

beforeEach(() => {
  const m = new Map<string, string>();
  globalThis.localStorage = {
    getItem: (k: string) => (m.has(k) ? m.get(k)! : null),
    setItem: (k: string, v: string) => void m.set(k, String(v)),
    removeItem: (k: string) => void m.delete(k),
  } as Storage;
  style = new Map();
  const fake = { setProperty: (k: string, v: string) => void style.set(k, v), removeProperty: (k: string) => void style.delete(k), colorScheme: "" };
  vi.stubGlobal("document", { documentElement: { dataset: {}, style: fake } });
  vi.stubGlobal("window", {
    dispatchEvent: vi.fn(),
    addEventListener: (_: string, h: typeof onStorage) => void (onStorage = h),
  });
});

describe("theme", () => {
  it("is dark when nothing or an unknown value is stored", () => {
    expect(loadTheme()).toBe("dark");
    localStorage.setItem("theme", "neon");
    expect(loadTheme()).toBe("dark");
  });

  it("stores and applies the Pink theme", () => {
    setTheme("pink");
    expect(loadTheme()).toBe("pink");
    expect(document.documentElement.dataset.theme).toBe("pink");
    expect(window.dispatchEvent).toHaveBeenCalled();
  });
});

describe("themes, custom, scene", () => {
  it("uncustomized dark and pink apply no inline tokens", () => {
    setTheme("dark");
    expect(style.size).toBe(0);
    setTheme("nord");
    expect(style.size).toBeGreaterThan(0);
    setTheme("pink");
    expect(style.size).toBe(0);
  });

  it("applies a theme's tokens and clears them on return to dark", () => {
    setTheme("nord");
    expect(style.get("--bg")).toBe("#2e3440");
    setTheme("dark");
    expect(style.size).toBe(0);
  });

  it("custom colors apply and are dropped when the theme changes", () => {
    setTheme("nord");
    setCustom({ ...findTheme("nord")!.base, bg: "#000000" });
    expect(style.get("--bg")).toBe("#000000");
    expect(loadCustom()?.bg).toBe("#000000");
    setTheme("ember");
    expect(loadCustom()).toBeNull();
  });

  it("rejects corrupt custom values", () => {
    setTheme("nord");
    const base = findTheme("nord")!.base;
    for (const v of ["{", '{"base":"nord"}', JSON.stringify({ base: "ember", colors: base }), JSON.stringify({ base: "nord", colors: { ...base, bg: "red" } })]) {
      localStorage.setItem("theme-custom", v);
      expect(loadCustom()).toBeNull();
    }
  });

  it("scene level round-trips; the old on flag reads as subtle", () => {
    expect(loadScene()).toBe("off");
    setScene("full");
    expect(loadScene()).toBe("full");
    setScene("subtle");
    expect(loadScene()).toBe("subtle");
    setScene("off");
    expect(localStorage.getItem("theme-scene")).toBeNull();
    expect(loadScene()).toBe("off");
    localStorage.setItem("theme-scene", "on");
    expect(loadScene()).toBe("subtle");
    localStorage.setItem("theme-scene", "junk");
    expect(loadScene()).toBe("off");
  });

  it("storage events for custom and scene re-apply and emit", () => {
    initTheme();
    for (const key of ["theme-custom", "theme-scene"]) {
      vi.mocked(window.dispatchEvent).mockClear();
      onStorage({ key });
      expect(window.dispatchEvent).toHaveBeenCalled();
    }
  });
});
