import { describe, expect, it } from "vitest";
import type { FileHit } from "../lib/api";
import { rankFiles } from "./rankFiles";

const hit = (rel: string, root: FileHit["root"] = "project"): FileHit => ({
  path: `/r/${rel}`,
  rel,
  root,
  base: "/r",
});

describe("rankFiles", () => {
  const hits = [
    hit("src/shell/Shell.tsx"),
    hit("src/shell/layoutStore.ts"),
    hit("src/lib/api.ts"),
    hit("notes/idea.md", "notes"),
  ];

  it("matches letters that are not adjacent", () => {
    expect(rankFiles(hits, "shtsx").map((h) => h.rel)).toEqual(["src/shell/Shell.tsx"]);
    expect(rankFiles(hits, "lstore").map((h) => h.rel)).toEqual(["src/shell/layoutStore.ts"]);
  });

  it("drops non-matches", () => {
    expect(rankFiles(hits, "zzzz")).toEqual([]);
  });

  it("puts the better match first", () => {
    const list = [hit("src/a/something-else-api.txt"), hit("src/lib/api.ts")];
    expect(rankFiles(list, "api.ts")[0].rel).toBe("src/lib/api.ts");
  });

  it("returns nothing for an empty query", () => {
    expect(rankFiles(hits, "")).toEqual([]);
    expect(rankFiles(hits, "   ")).toEqual([]);
  });

  it("keeps only the top 200", () => {
    const many = Array.from({ length: 500 }, (_, i) => hit(`dir/file${i}.ts`));
    expect(rankFiles(many, "file")).toHaveLength(200);
  });
});
