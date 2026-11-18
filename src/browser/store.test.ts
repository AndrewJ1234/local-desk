import { describe, expect, it, vi } from "vitest";
import { browserStore, setBrowserActions, setBrowserEntries } from "./store";

describe("browserStore", () => {
  it("is empty and does nothing before the Browser sets it", () => {
    expect(browserStore.entries()).toEqual([]);
    expect(() => {
      browserStore.show(1);
      browserStore.open("https://a.com");
      browserStore.newPrivate();
    }).not.toThrow();
  });

  it("passes entries and actions through once set", () => {
    const show = vi.fn();
    const newPrivate = vi.fn();
    setBrowserEntries([{ kind: "tab", id: 3, url: "https://a.com", text: "A — Main" }]);
    setBrowserActions({ show, open: vi.fn(), newPrivate });
    expect(browserStore.entries()).toHaveLength(1);
    browserStore.show(3);
    browserStore.newPrivate();
    expect(show).toHaveBeenCalledWith(3);
    expect(newPrivate).toHaveBeenCalled();
  });
});
