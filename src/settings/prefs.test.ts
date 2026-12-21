import { beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_PREFS, loadPrefs, setPrefs, startWorkspace } from "./prefs";

describe("prefs", () => {
  const vars = new Map<string, string>();
  beforeEach(() => {
    const m = new Map<string, string>();
    globalThis.localStorage = {
      getItem: (k: string) => m.get(k) ?? null,
      setItem: (k: string, v: string) => void m.set(k, v),
    } as Storage;
    vars.clear();
    globalThis.document = {
      documentElement: { style: { setProperty: (k: string, v: string) => void vars.set(k, v) } },
    } as unknown as Document;
    globalThis.window = { dispatchEvent: () => true } as unknown as Window & typeof globalThis;
  });

  it("defaults when nothing is saved or the value is garbage", () => {
    expect(loadPrefs()).toEqual(DEFAULT_PREFS);
    localStorage.setItem("prefs", "{not json");
    expect(loadPrefs()).toEqual(DEFAULT_PREFS);
  });

  it("keeps valid fields and drops invalid ones", () => {
    localStorage.setItem("prefs", JSON.stringify({ codeFont: 16, noteFont: 99, tabWidth: 3, wrap: true, openOn: "nope" }));
    expect(loadPrefs()).toEqual({ ...DEFAULT_PREFS, codeFont: 16, wrap: true });
  });

  it("saves a patch and reads it back", () => {
    setPrefs({ tabWidth: 4, openOn: "code" });
    expect(loadPrefs()).toMatchObject({ tabWidth: 4, openOn: "code" });
    expect(vars.get("--code-fs")).toBe("13px");
  });

  it("opens on the last workspace unless one is chosen", () => {
    localStorage.setItem("activeWorkspace", "finance");
    expect(startWorkspace()).toBe("finance");
    setPrefs({ openOn: "notes" });
    expect(startWorkspace()).toBe("notes");
  });

  it("new tab page defaults to minimal and keeps only minimal or glance", () => {
    expect(loadPrefs().newTab).toBe("minimal");
    localStorage.setItem("prefs", JSON.stringify({ newTab: "fancy" }));
    expect(loadPrefs().newTab).toBe("minimal");
    setPrefs({ newTab: "glance" });
    expect(loadPrefs().newTab).toBe("glance");
  });

  it("reviewView defaults to compact, round-trips expanded, rejects junk", () => {
    expect(loadPrefs().reviewView).toBe("compact");
    setPrefs({ reviewView: "expanded" });
    expect(loadPrefs().reviewView).toBe("expanded");
    localStorage.setItem("prefs", JSON.stringify({ reviewView: "wide" }));
    expect(loadPrefs().reviewView).toBe("compact");
  });
});
