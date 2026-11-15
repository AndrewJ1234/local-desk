import { describe, expect, it } from "vitest";
import { fileBadge } from "./fileBadge";

describe("fileBadge", () => {
  it("tells look-alike files apart", () => {
    const pkg = fileBadge("package.json");
    const ts = fileBadge("tsconfig.node.json");
    const json = fileBadge("data.json");
    expect(new Set([pkg.color, ts.color, json.color]).size).toBe(3);
    expect(fileBadge("CLAUDE.md").color).not.toBe(fileBadge("notes.md").color);
    expect(fileBadge("README.md").label).toBe("i");
  });

  it("treats lock files as faint, whatever their extension", () => {
    for (const n of ["pnpm-lock.yaml", "Cargo.lock", "package-lock.json", "yarn.lock"])
      expect(fileBadge(n).label).toBe("LK");
  });

  it("reads the last extension and falls back to a dot", () => {
    expect(fileBadge("vite.config.ts").label).toBe("TS");
    expect(fileBadge("App.TSX").label).toBe("TSX");
    expect(fileBadge(".gitignore").label).toBe("GIT");
    expect(fileBadge(".env.local").label).toBe("ENV");
    expect(fileBadge("LICENSE").label).toBe("·");
    expect(fileBadge(".hidden").label).toBe("·");
  });
});
