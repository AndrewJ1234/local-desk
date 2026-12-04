import { describe, expect, it } from "vitest";
import { terminalKeyText } from "./terminalKeys";

const key = (k: string, mods: Partial<{ metaKey: boolean; ctrlKey: boolean; altKey: boolean; shiftKey: boolean }> = {}) => ({
  key: k,
  metaKey: false,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  ...mods,
});

describe("terminalKeyText", () => {
  it("maps ⌘←, ⌘→, ⌘⌫ to Ctrl-A, Ctrl-E, Ctrl-U", () => {
    expect(terminalKeyText(key("ArrowLeft", { metaKey: true }))).toBe("\x01");
    expect(terminalKeyText(key("ArrowRight", { metaKey: true }))).toBe("\x05");
    expect(terminalKeyText(key("Backspace", { metaKey: true }))).toBe("\x15");
  });

  it("leaves other keys to xterm", () => {
    expect(terminalKeyText(key("ArrowLeft"))).toBeNull();
    expect(terminalKeyText(key("ArrowLeft", { altKey: true }))).toBeNull();
    expect(terminalKeyText(key("ArrowLeft", { metaKey: true, shiftKey: true }))).toBeNull();
    expect(terminalKeyText(key("c", { metaKey: true }))).toBeNull();
  });
});
