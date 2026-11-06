import { beforeEach, describe, expect, it } from "vitest";
import {
  loadActiveWorkspace,
  loadLayout,
  loadSidebar,
  saveActiveWorkspace,
  saveLayout,
  saveSidebar,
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
