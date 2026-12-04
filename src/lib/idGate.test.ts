import { describe, expect, it } from "vitest";
import { idGate } from "./idGate";

describe("idGate", () => {
  it("replays early events for the opened id, in order, then forwards live ones", () => {
    const g = idGate<string>();
    g.push(7, "a");
    g.push(8, "other terminal");
    g.push(7, "b");
    const got: string[] = [];
    g.open(7, (v) => got.push(v));
    g.push(7, "c");
    g.push(8, "ignored");
    expect(got).toEqual(["a", "b", "c"]);
  });
});
