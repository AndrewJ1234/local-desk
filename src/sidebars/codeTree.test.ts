import { describe, expect, it } from "vitest";
import type { Entry } from "../lib/api";
import { refreshTree } from "./codeTree";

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
