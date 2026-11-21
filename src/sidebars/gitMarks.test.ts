import { describe, expect, it } from "vitest";
import { gitMarks, markClass } from "./gitMarks";

describe("gitMarks", () => {
  const m = gitMarks(
    [
      { path: "/p/src/a.ts", kind: "U" },
      { path: "/p/src/ui/b.ts", kind: "M" },
      { path: "/p/src/ui/gone.ts", kind: "D" },
      { path: "/p/tmp", kind: "U" },
      { path: "/p/top.ts", kind: "M" },
    ],
    "/p",
  );

  it("keeps each file's kind", () => {
    expect(m.files.get("/p/src/a.ts")).toBe("U");
    expect(m.files.get("/p/tmp")).toBe("U");
  });

  it("marks every folder above a change with its strongest kind, not the root", () => {
    expect(m.dirs.get("/p/src/ui")).toBe("D");
    expect(m.dirs.get("/p/src")).toBe("D");
    expect(m.dirs.has("/p")).toBe(false);
    expect([...m.dirs.keys()].sort()).toEqual(["/p/src", "/p/src/ui"]);
  });

  it("does not mark a sibling folder that shares a name prefix", () => {
    const n = gitMarks([{ path: "/p/srcx/a.ts", kind: "M" }], "/p/src");
    expect(n.dirs.size).toBe(0);
  });

  it("maps kinds to colors", () => {
    expect(["M", "A", "U", "D", "!"].map((k) => markClass(k as "M"))).toEqual([
      "git-mod",
      "git-new",
      "git-new",
      "git-del",
      "git-del",
    ]);
  });
});
