import { describe, expect, it } from "vitest";
import { iconBarClick, iconsFor, panelKeyWorkspace } from "./iconBarClick";

describe("iconBarClick", () => {
  it("shows an inactive panel and opens the sidebar", () => {
    expect(iconBarClick("search", "files", true)).toEqual({ panel: "search", open: true });
    expect(iconBarClick("search", "files", false)).toEqual({ panel: "search", open: true });
  });

  it("hides the sidebar when the active icon is clicked", () => {
    expect(iconBarClick("files", "files", true)).toEqual({ panel: "files", open: false });
  });

  it("reopens a hidden sidebar when the active icon is clicked", () => {
    expect(iconBarClick("files", "files", false)).toEqual({ panel: "files", open: true });
  });
});

describe("iconsFor", () => {
  it("shows Git in Code only", () => {
    expect(iconsFor("code")).toEqual(["files", "search", "git"]);
    expect(iconsFor("notes")).toEqual(["files", "search"]);
  });
});

describe("panelKeyWorkspace", () => {
  it("keeps Notes for its own panels and sends the rest to Code", () => {
    expect(panelKeyWorkspace("notes", "files")).toBe("notes");
    expect(panelKeyWorkspace("notes", "git")).toBe("code");
    expect(panelKeyWorkspace("code", "files")).toBe("code");
    expect(panelKeyWorkspace("today", "files")).toBe("code");
    expect(panelKeyWorkspace("browser", "git")).toBe("code");
  });
});
