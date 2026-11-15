import { describe, expect, it } from "vitest";
import { tabAction } from "./tabKeys";

describe("tabAction", () => {
  it("⌘T opens a terminal in Code and asks a note name in Notes", () => {
    expect(tabAction("code", "new-tab")).toBe("new-terminal");
    expect(tabAction("notes", "new-tab")).toBe("ask-note-name");
  });

  it("⌘W closes the active tab in Code and Notes", () => {
    expect(tabAction("code", "close-tab")).toBe("close-active");
    expect(tabAction("notes", "close-tab")).toBe("close-active");
  });

  it("does nothing in workspaces without tabs", () => {
    for (const ws of ["today", "habits", "finance"] as const) {
      expect(tabAction(ws, "new-tab")).toBeNull();
      expect(tabAction(ws, "close-tab")).toBeNull();
    }
  });
});
