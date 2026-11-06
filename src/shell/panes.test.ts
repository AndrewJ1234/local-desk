import { describe, expect, it, vi } from "vitest";
import { confirmClose, isPanelDirty, setPanelDirty } from "./panes";

describe("closing editor tabs", () => {
  it("closes a clean tab without asking", async () => {
    const ask = vi.fn(async () => false);
    expect(await confirmClose(false, ask)).toBe(true);
    expect(ask).not.toHaveBeenCalled();
  });

  it("asks before closing a dirty tab and respects the answer", async () => {
    expect(await confirmClose(true, async () => false)).toBe(false);
    expect(await confirmClose(true, async () => true)).toBe(true);
  });

  it("tracks dirty panels by id", () => {
    setPanelDirty("editor-1", true);
    expect(isPanelDirty("editor-1")).toBe(true);
    setPanelDirty("editor-1", false);
    expect(isPanelDirty("editor-1")).toBe(false);
  });
});
