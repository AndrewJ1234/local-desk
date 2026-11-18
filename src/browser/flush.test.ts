import { describe, expect, it } from "vitest";
import { flushThen } from "./flush";

describe("flushThen", () => {
  it("saves to the end before next runs", async () => {
    const log: string[] = [];
    const h = { save: async () => { await Promise.resolve(); log.push("saved"); } };
    expect(await flushThen(h, () => log.push("next"))).toBeNull();
    expect(log).toEqual(["saved", "next"]);
  });
  it("does not run next when save fails", async () => {
    let ran = false;
    const err = await flushThen({ save: () => Promise.reject(new Error("disk")) }, () => (ran = true));
    expect(ran).toBe(false);
    expect(err).toContain("disk");
  });
  it("runs next with no editor", async () => {
    let ran = false;
    await flushThen(null, () => (ran = true));
    expect(ran).toBe(true);
  });
});
