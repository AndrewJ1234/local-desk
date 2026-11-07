import { describe, expect, it } from "vitest";
import { connectionRows } from "./connectionsRows";
import type { Hit } from "../lib/api";

const hit = (path: string, line: number): Hit => ({
  path,
  line,
  kind: "capture",
  date_ms: 0,
  title: path,
  excerpt: "",
});

describe("connectionRows", () => {
  it("keeps a thought that is both linked and similar once, as a link", () => {
    const rows = connectionRows({
      links_in: [hit("/n/a.md", 4)],
      similar: [{ ...hit("/n/a.md", 4), shared: ["lease"] }, { ...hit("/n/b.md", 1), shared: ["a", "b"] }],
    });
    expect(rows.map((r) => [r.hit.path, r.group])).toEqual([
      ["/n/a.md", "links"],
      ["/n/b.md", "similar"],
    ]);
  });

  it("says which words are shared", () => {
    const [row] = connectionRows({ links_in: [], similar: [{ ...hit("/n/b.md", 1), shared: ["a", "b"] }] });
    expect(row.reason).toBe("shares: a, b");
  });
});
