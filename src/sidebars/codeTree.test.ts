import { describe, expect, it } from "vitest";
import type { Entry } from "../lib/api";
import { isIgnored, loadIgnored, refreshTree } from "./codeTree";

const entry = (path: string): Entry => ({ name: path, path, is_dir: false, modified_ms: 0 });

describe("refreshTree", () => {
  it("re-lists root and expanded folders and reports vanished ones", async () => {
    const disk: Record<string, Entry[]> = {
      "/p": [entry("/p/src"), entry("/p/new.txt")],
      "/p/src": [entry("/p/src/a.ts")],
    };
    const list = async (dir: string) => {
      if (!disk[dir]) throw new Error("gone");
      return disk[dir];
    };
    const got = await refreshTree("/p", new Set(["/p/src", "/p/old"]), list);
    expect(got.children).toEqual({ "/p": disk["/p"], "/p/src": disk["/p/src"] });
    expect(got.gone).toEqual(["/p/old"]);
  });
});

describe("ignored sets", () => {
  it("fades named entries, inherits from ignored parents, treats missing sets as not ignored", async () => {
    const asked: string[] = [];
    const map = await loadIgnored(["/p/node_modules/x", "/p", "/p/src"], async (dir) => {
      asked.push(dir);
      if (dir === "/p/src") throw new Error("not a repo");
      return ["node_modules"];
    });
    expect(asked).toEqual(["/p", "/p/src"]);
    expect(isIgnored(map, "/p/node_modules")).toBe(true);
    expect(isIgnored(map, "/p/node_modules/x/y.js")).toBe(true);
    expect(isIgnored(map, "/p/src/a.ts")).toBe(false);
    expect(isIgnored({}, "/p/a.ts")).toBe(false);
  });

  it("asks one depth level in parallel, parents before children", async () => {
    const log: string[] = [];
    const fetch = async (dir: string) => {
      log.push(`start ${dir}`);
      await Promise.resolve();
      log.push(`end ${dir}`);
      return dir === "/p" ? ["skip"] : [];
    };
    await loadIgnored(["/p/skip/deep", "/p/a", "/p/b", "/p"], fetch);
    expect(log).toEqual(["start /p", "end /p", "start /p/a", "start /p/b", "end /p/a", "end /p/b"]);
  });
});
