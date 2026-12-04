import { beforeEach, describe, expect, it } from "vitest";
import {
  loadActiveWorkspace,
  loadLayout,
  loadSidebar,
  loadSidebarWidth,
  saveActiveWorkspace,
  saveLayout,
  saveLayoutKey,
  saveSidebar,
  saveSidebarWidth,
  sidebarDrag,
  sidebarLiveWidth,
} from "./layoutStore";
import type { SerializedDockview } from "dockview-react";

beforeEach(() => {
  const m = new Map<string, string>();
  globalThis.localStorage = {
    getItem: (k: string) => (m.has(k) ? m.get(k)! : null),
    setItem: (k: string, v: string) => void m.set(k, String(v)),
    removeItem: (k: string) => void m.delete(k),
    clear: () => m.clear(),
    key: () => null,
    length: 0,
  } as Storage;
});

describe("layoutStore", () => {
  it("a saved workspace that no longer exists (journal) opens Today", () => {
    localStorage.setItem("activeWorkspace", "journal");
    expect(loadActiveWorkspace()).toBe("today");
    saveActiveWorkspace("habits");
    expect(loadActiveWorkspace()).toBe("habits");
  });

  it("roundtrips a layout", () => {
    const layout = { grid: { root: { type: "branch" } } } as unknown as SerializedDockview;
    saveLayout("code", layout);
    expect(loadLayout("code")).toEqual(layout);
  });

  it("returns null for corrupt JSON", () => {
    globalThis.localStorage.setItem("layout:code", "{not json");
    expect(loadLayout("code")).toBeNull();
  });

  it("defaults the active workspace to today", () => {
    expect(loadActiveWorkspace()).toBe("today");
  });

  it("drops an unknown stored workspace", () => {
    saveActiveWorkspace("nope" as never);
    expect(loadActiveWorkspace()).toBe("today");
  });

  it("persists the active workspace", () => {
    saveActiveWorkspace("notes");
    expect(loadActiveWorkspace()).toBe("notes");
  });

  it("defaults sidebars to open", () => {
    expect(loadSidebar("code")).toBe(true);
    saveSidebar("code", false);
    expect(loadSidebar("code")).toBe(false);
  });
});

describe("sidebar width", () => {
  it("defaults to 260 and round-trips a saved width", () => {
    expect(loadSidebarWidth()).toBe(260);
    saveSidebarWidth(340);
    expect(loadSidebarWidth()).toBe(340);
  });

  it("ignores a corrupt or out-of-range saved width", () => {
    localStorage.setItem("sidebarWidth", "abc");
    expect(loadSidebarWidth()).toBe(260);
    localStorage.setItem("sidebarWidth", "5000");
    expect(loadSidebarWidth()).toBe(600);
  });

  it("clamps a drag to 160..600 and closes below 100", () => {
    expect(sidebarDrag(300)).toEqual({ close: false, width: 300 });
    expect(sidebarDrag(120)).toEqual({ close: false, width: 160 });
    expect(sidebarDrag(900)).toEqual({ close: false, width: 600 });
    expect(sidebarDrag(99)).toEqual({ close: true, width: 160 });
  });
});

describe("sidebar live drag", () => {
  it("follows the pointer down to 0 and up to 600", () => {
    expect(sidebarLiveWidth(40)).toBe(40);
    expect(sidebarLiveWidth(-25)).toBe(0);
    expect(sidebarLiveWidth(900)).toBe(600);
  });
});

describe("saving a layout", () => {
  it("never saves a terminal's first command, so a restart does not rerun it", () => {
    const json = {
      panels: { t: { id: "t", params: { kind: "terminal", run: "gh auth login", title: "x" } } },
    } as unknown as SerializedDockview;
    saveLayout("code", json);
    saveLayoutKey("project:/a", json);
    for (const key of ["layout:code", "project:/a"]) {
      const saved = localStorage.getItem(key)!;
      expect(saved).not.toContain("gh auth login");
      expect(saved).toContain('"title":"x"');
    }
  });
});
