import { describe, expect, it, vi } from "vitest";

vi.mock("../lib/api", () => ({ errorText: (e: unknown) => String(e) }));

import { saveField, saveNudgeTime, SECTIONS } from "./field";

describe("saveField", () => {
  it("skips unchanged values", async () => {
    const save = vi.fn();
    expect(await saveField(" claude ", "claude", save)).toBeNull();
    expect(save).not.toHaveBeenCalled();
  });

  it("saves a changed value", async () => {
    const save = vi.fn(async () => {});
    expect(await saveField("codex", "claude", save)).toBeNull();
    expect(save).toHaveBeenCalledWith("codex");
  });

  it("returns the error text and does not throw", async () => {
    expect(await saveField("25:00", "21:00", async () => { throw "bad time"; })).toBe("bad time");
  });
});

describe("SECTIONS", () => {
  it("lists the eight sections in order", () => {
    expect(SECTIONS.map((s) => s.label)).toEqual(
      ["General", "Projects", "Editor", "Appearance", "Shortcuts", "Journal", "Weather", "Privacy & access"],
    );
  });
});

describe("saveNudgeTime", () => {
  it("keeps the nudge enabled flag when only the time changes", async () => {
    const setNudge = vi.fn(async () => {});
    await saveNudgeTime("22:30", { nudge_enabled: false, nudge_time: "21:00" }, setNudge);
    expect(setNudge).toHaveBeenCalledWith(false, "22:30");
  });
});
