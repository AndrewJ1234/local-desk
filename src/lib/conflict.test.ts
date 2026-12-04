import { describe, expect, it } from "vitest";
import { canSave, onDiskChange, resolve } from "./conflict";

describe("conflict", () => {
  it("reloads a clean tab when the disk changes", () => {
    expect(onDiskChange({ dirty: false, diskChanged: false })).toEqual({ action: "reload" });
  });

  it("shows a banner on a dirty tab", () => {
    expect(onDiskChange({ dirty: true, diskChanged: false })).toEqual({ action: "banner" });
  });

  it("blocks saving while the banner is shown", () => {
    expect(canSave({ dirty: true, diskChanged: true })).toBe(false);
    expect(canSave({ dirty: true, diskChanged: false })).toBe(true);
  });

  it("keep mine stays dirty and saveable", () => {
    const s = resolve({ dirty: true, diskChanged: true }, "keepMine");
    expect(s).toEqual({ dirty: true, diskChanged: false });
    expect(canSave(s)).toBe(true);
  });

  it("reload clears dirty and the banner", () => {
    expect(resolve({ dirty: true, diskChanged: true }, "reload")).toEqual({
      dirty: false,
      diskChanged: false,
    });
  });
});
