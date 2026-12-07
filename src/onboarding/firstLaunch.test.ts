import { describe, expect, it, vi } from "vitest";
import { firstLaunch } from "./firstLaunch";

function deps(onboarded: boolean, welcomeFails = false, doneFails = false) {
  const calls: string[] = [];
  return {
    calls,
    d: {
      onboarded: async () => onboarded,
      openWelcome: async () => {
        calls.push("welcome");
        if (welcomeFails) throw new Error("disk");
      },
      markDone: async () => {
        calls.push("done");
        if (doneFails) throw new Error("disk");
      },
      startTour: () => void calls.push("tour"),
    },
  };
}

describe("firstLaunch", () => {
  it("does nothing for an onboarded user", async () => {
    const { calls, d } = deps(true);
    await firstLaunch(d);
    expect(calls).toEqual([]);
  });
  it("opens welcome, marks done, then starts the tour, in that order", async () => {
    const { calls, d } = deps(false);
    await firstLaunch(d);
    expect(calls).toEqual(["welcome", "done", "tour"]);
  });
  it("still marks done and starts the tour when the welcome write fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { calls, d } = deps(false, true);
    await firstLaunch(d);
    expect(calls).toEqual(["welcome", "done", "tour"]);
  });
  it("still starts the tour when marking done fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { calls, d } = deps(false, false, true);
    await firstLaunch(d);
    expect(calls).toEqual(["welcome", "done", "tour"]);
  });
});
