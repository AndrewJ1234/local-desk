import { describe, expect, it } from "vitest";
import { tabColor, withTabColor } from "./tabColor";

describe("tabColor", () => {
  it("uses the tab's own color when it is a space color", () => {
    expect(tabColor("green", "#0a84ff")).toBe("#32d74b");
  });

  it("falls back to the project color when the tab has none or an unknown one", () => {
    expect(tabColor(undefined, "#0a84ff")).toBe("#0a84ff");
    expect(tabColor("pink", "#0a84ff")).toBe("#0a84ff");
    expect(tabColor("toString", "#0a84ff")).toBe("#0a84ff");
  });
});

describe("withTabColor", () => {
  const base = { background: "#0d0d0d", cursor: "#f5f5f7", selectionBackground: "#0a84ff61" };

  it("puts the color on the cursor and a 35% selection, keeping the rest", () => {
    expect(withTabColor(base, "#32d74b")).toEqual({
      background: "#0d0d0d",
      cursor: "#32d74b",
      selectionBackground: "#32d74b59",
    });
  });

  it("keeps the theme as it is without a color", () => {
    expect(withTabColor(base, "")).toEqual(base);
  });
});
