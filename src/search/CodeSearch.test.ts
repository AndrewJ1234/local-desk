import { describe, expect, it, vi } from "vitest";

vi.mock("../shell/actions", () => ({ shell: {} }));
const { byFile } = await import("./CodeSearch");

const h = (path: string, line: number) => ({ path, rel: path, base: "/p", line, text: "" });

describe("byFile", () => {
  it("groups consecutive lines of one file, keeping the order", () => {
    const g = byFile([h("a", 1), h("a", 9), h("b", 2), h("a", 20)]);
    expect(g.map((x) => x.map((y) => `${y.path}:${y.line}`))).toEqual([["a:1", "a:9"], ["b:2"], ["a:20"]]);
  });
});
