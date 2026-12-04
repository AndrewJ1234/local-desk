import { describe, expect, it } from "vitest";
import { flushThen } from "./flush";

describe("flushThen", () => {
  it("runs next after flush resolves true", async () => {
    const log: string[] = [];
    const h = { flush: async () => { await Promise.resolve(); log.push("flushed"); return true; } };
    expect(await flushThen(h, () => log.push("next"))).toBe(true);
    expect(log).toEqual(["flushed", "next"]);
  });
  it("does not run next when flush resolves false", async () => {
    let ran = false;
    expect(await flushThen({ flush: async () => false }, () => (ran = true))).toBe(false);
    expect(ran).toBe(false);
  });
  it("does not run next when flush rejects", async () => {
    let ran = false;
    await flushThen({ flush: () => Promise.reject(new Error("x")) }, () => (ran = true));
    expect(ran).toBe(false);
  });
  it("runs next with no editor", async () => {
    let ran = false;
    await flushThen(null, () => (ran = true));
    expect(ran).toBe(true);
  });
});
