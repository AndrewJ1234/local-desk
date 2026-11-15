import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AUTOSAVE_MS, autosave } from "./autosave";

describe("autosave", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("saves once, 1 s after the last change", () => {
    const save = vi.fn();
    const a = autosave(save);
    a.changed();
    vi.advanceTimersByTime(600);
    a.changed();
    vi.advanceTimersByTime(AUTOSAVE_MS - 1);
    expect(save).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(save).toHaveBeenCalledTimes(1);
    expect(AUTOSAVE_MS).toBe(1000);
  });

  it("does not save after cancel (editor closed)", () => {
    const save = vi.fn();
    const a = autosave(save);
    a.changed();
    a.cancel();
    vi.advanceTimersByTime(AUTOSAVE_MS * 2);
    expect(save).not.toHaveBeenCalled();
  });
});
