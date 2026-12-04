import { describe, expect, it, vi } from "vitest";
import { spaceItems } from "./menus";
import { projectItems } from "../code/projectMenu";
import type { Space } from "./tabs";

const sp = (id: number, name: string): Space => ({ id, name, color: "blue" });
const commands = (items: unknown[]) => items.filter((i): i is { label: string; checked?: boolean; hint?: string; onSelect: () => void } => typeof i === "object" && i !== null && "label" in i);

describe("spaceItems", () => {
  it("checks the current space, shows ⌃ hints, and offers Delete only with 2+ spaces", () => {
    const act = vi.fn();
    const items = spaceItems([sp(1, "Personal"), sp(2, "code")], 2, act);
    const c = commands(items);
    expect(c.map((i) => [i.label, i.checked, i.hint])).toEqual([
      ["Personal", false, "⌃1"],
      ["code", true, "⌃2"],
      ["New Space…", undefined, undefined],
      ["Rename “code”…", undefined, undefined],
      ["Delete “code”…", undefined, undefined],
    ]);
    c[0].onSelect();
    expect(act).toHaveBeenCalledWith({ kind: "switch", id: 1 });
    expect(commands(spaceItems([sp(1, "Only")], 1, act)).some((i) => i.label.startsWith("Delete"))).toBe(false);
  });
});

describe("projectItems", () => {
  it("checks the active project and its color, and offers Close only with 2+ projects", () => {
    const act = vi.fn();
    const list = [
      { path: "/a/app", color: "green" as const },
      { path: "/a/site", color: "blue" as const },
    ];
    const items = projectItems(list, "/a/app", act);
    expect(commands(items).map((i) => [i.label, i.checked])).toEqual([
      ["app", true],
      ["site", false],
      ["Open Project…", undefined],
      ["Close “app”", undefined],
    ]);
    const row = items.find((i) => typeof i === "object" && "swatches" in i) as { swatches: { label: string; checked: boolean; onSelect: () => void }[] };
    expect(row.swatches.filter((s) => s.checked).map((s) => s.label)).toEqual(["Green"]);
    row.swatches[0].onSelect();
    expect(act).toHaveBeenCalledWith({ kind: "color", color: "blue" });
    expect(commands(projectItems([list[0]], "/a/app", act)).some((i) => i.label.startsWith("Close"))).toBe(false);
  });
});
