import { beforeEach, describe, expect, it, vi } from "vitest";
import { loadTheme, setTheme } from "./theme";

beforeEach(() => {
  const m = new Map<string, string>();
  globalThis.localStorage = {
    getItem: (k: string) => (m.has(k) ? m.get(k)! : null),
    setItem: (k: string, v: string) => void m.set(k, String(v)),
  } as Storage;
  vi.stubGlobal("document", { documentElement: { dataset: {} } });
  vi.stubGlobal("window", { dispatchEvent: vi.fn() });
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
