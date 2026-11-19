import { beforeEach, describe, expect, it } from "vitest";
import { addProject, loadProjects, projectName, removeProject, saveProjects, setColor } from "./projects";
import { codeLayoutKey, loadLayoutKey, migrateCodeLayout, saveLayoutKey } from "../shell/layoutStore";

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

describe("projects", () => {
  it("add dedupes and picks the next free color", () => {
    const a = addProject([], "/a");
    expect(a).toEqual([{ path: "/a", color: "blue" }]);
    expect(addProject(a, "/a")).toEqual(a);
    expect(addProject(a, "/b")[1].color).toBe("green");
  });

  it("add cycles colors when all are used", () => {
    let l = [] as ReturnType<typeof addProject>;
    for (let i = 0; i < 7; i++) l = addProject(l, `/p${i}`);
    expect(l).toHaveLength(7);
    expect(l[6].color).toBeTruthy();
  });

  it("remove never removes the last project", () => {
    const l = addProject(addProject([], "/a"), "/b");
    expect(removeProject(l, "/a").map((p) => p.path)).toEqual(["/b"]);
    expect(removeProject([l[0]], "/a")).toEqual([l[0]]);
  });

  it("setColor changes one project", () => {
    const l = addProject([], "/a");
    expect(setColor(l, "/a", "red")[0].color).toBe("red");
  });

  it("load: bad JSON gives just the active project", () => {
    localStorage.setItem("codeProjects", "{nope");
    expect(loadProjects("/x")).toEqual([{ path: "/x", color: "blue" }]);
    expect(loadProjects(null)).toEqual([]);
  });

  it("load drops bad entries and adds a missing active project", () => {
    localStorage.setItem(
      "codeProjects",
      JSON.stringify([{ path: "/a", color: "red" }, { path: 3, color: "red" }, { path: "/b", color: "pink" }]),
    );
    expect(loadProjects("/c")).toEqual([
      { path: "/a", color: "red" },
      { path: "/c", color: "blue" },
    ]);
  });

  it("save then load roundtrips", () => {
    const l = addProject([], "/a");
    saveProjects(l);
    expect(loadProjects("/a")).toEqual(l);
  });

  it("projectName is the last part", () => {
    expect(projectName("/Users/me/app")).toBe("app");
    expect(projectName("/Users/me/app/")).toBe("app");
  });
});

describe("per-project layouts", () => {
  it("key and roundtrip", () => {
    expect(codeLayoutKey("/a")).toBe("layout:code:/a");
    saveLayoutKey("k", { a: 1 } as never);
    expect(loadLayoutKey("k")).toEqual({ a: 1 });
    localStorage.setItem("bad", "{x");
    expect(loadLayoutKey("bad")).toBeNull();
  });

  it("migrates layout:code once", () => {
    localStorage.setItem("layout:code", '{"a":1}');
    migrateCodeLayout("/a");
    expect(loadLayoutKey(codeLayoutKey("/a"))).toEqual({ a: 1 });
    expect(localStorage.getItem("layout:code")).toBeNull();
    localStorage.setItem("layout:code", '{"a":2}');
    migrateCodeLayout("/a"); // key exists already: keep it
    expect(loadLayoutKey(codeLayoutKey("/a"))).toEqual({ a: 1 });
  });
});
