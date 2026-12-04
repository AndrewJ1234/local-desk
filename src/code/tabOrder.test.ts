import { describe, expect, it } from "vitest";
import { compareTreePaths, insertIndex, tabHints } from "./tabOrder";

describe("compareTreePaths", () => {
  it("sorts like the file tree: folders before files, nested folders together", () => {
    const sorted = ["/p/a/z.ts", "/p/b.ts", "/p/a/b/c.ts", "/p/A.md"].sort(compareTreePaths);
    expect(sorted).toEqual(["/p/a/b/c.ts", "/p/a/z.ts", "/p/A.md", "/p/b.ts"]);
  });
});

describe("insertIndex", () => {
  it("goes after the file tabs that sort before it", () => {
    expect(insertIndex([{ path: "/p/a.ts" }, { path: "/p/c.ts" }, {}], "/p/b.ts")).toBe(1);
  });
  it("never goes after a terminal", () => {
    expect(insertIndex([{}], "/p/x.ts")).toBe(0);
    expect(insertIndex([{ path: "/p/a.ts" }, {}], "/p/z.ts")).toBe(1);
  });
});

describe("tabHints", () => {
  it("shows the nearest folder, nothing for a root file", () => {
    const h = tabHints(["/p/README.md", "/p/f/src/components/ui/Button.tsx"], "/p");
    expect(h.get("/p/README.md")).toBe("");
    expect(h.get("/p/f/src/components/ui/Button.tsx")).toBe("ui/");
  });
  it("adds folders until two same-looking tabs differ", () => {
    const h = tabHints(["/p/web/ui/index.ts", "/p/admin/ui/index.ts", "/p/ui/Button.tsx"], "/p");
    expect(h.get("/p/web/ui/index.ts")).toBe("web/ui/");
    expect(h.get("/p/admin/ui/index.ts")).toBe("admin/ui/");
    expect(h.get("/p/ui/Button.tsx")).toBe("ui/");
  });
  it("stops at the root when paths can never differ", () => {
    const h = tabHints(["/p/x/i.ts", "/p/x/i.ts"], "/p");
    expect(h.get("/p/x/i.ts")).toBe("x/");
  });
  it("uses the path's own folders outside the root", () => {
    expect(tabHints(["/other/lib/a.ts"], "/p").get("/other/lib/a.ts")).toBe("lib/");
    expect(tabHints(["/q/a.ts"]).get("/q/a.ts")).toBe("q/");
  });
});
