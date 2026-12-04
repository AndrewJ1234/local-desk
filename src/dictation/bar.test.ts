import { describe, expect, it } from "vitest";
import { barShown } from "./Dictation";

describe("barShown", () => {
  it("is hidden only when idle with no note", () => {
    expect(barShown({ status: "idle", note: null })).toBe(false);
    expect(barShown({ status: "idle", note: "Mic off" })).toBe(true);
    expect(barShown({ status: "starting" })).toBe(true);
    expect(barShown({ status: "listening", startedAt: 0, partial: "" })).toBe(true);
    expect(barShown({ status: "downloading", pct: 3 })).toBe(true);
  });
});
