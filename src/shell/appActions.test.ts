import { describe, expect, it } from "vitest";
import { APP_ACTIONS, keyFor, keyLabel, runAppAction } from "./appActions";

describe("keyLabel", () => {
  it("turns accelerators into mac glyphs", () => {
    expect(keyLabel("CmdOrCtrl+Shift+F")).toBe("⌘⇧F");
    expect(keyLabel("RightAlt")).toBe("double-tap right ⌥");
    expect(keyLabel("Ctrl+`")).toBe("⌃`");
    expect(keyLabel("Ctrl+Shift+G")).toBe("⌃⇧G");
    expect(keyLabel("CmdOrCtrl+Shift+]")).toBe("⌘⇧]");
    expect(keyLabel("CmdOrCtrl+1")).toBe("⌘1");
    expect(keyLabel("Ctrl+F5")).toBe("⌃F5");
  });
  it("throws on an unknown modifier", () => expect(() => keyLabel("Super+K")).toThrow("unknown modifier in Super+K"));
  it("labels every action key", () => APP_ACTIONS.forEach((a) => expect(() => keyLabel(a.key)).not.toThrow()));
});

describe("actions", () => {
  it("lists 27 actions", () => expect(APP_ACTIONS.length).toBe(27));
  it("keyFor finds a label and throws for unknown ids", () => {
    expect(keyFor("toggle-terminal")).toBe("⌃`");
    expect(keyFor("new-ai-terminal")).toBe("⌘⇧R");
    expect(() => keyFor("nope")).toThrow();
  });
  it("runAppAction with nothing registered does not throw", () => {
    expect(() => runAppAction("x")).not.toThrow();
  });
});
