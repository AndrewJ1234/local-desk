import { describe, expect, it } from "vitest";
import { joinText, matchesShortcut, resolveTarget, terminalText } from "./target";

const none = { inEditor: false, editorConnected: false, termId: null, isTextInput: false };

describe("resolveTarget", () => {
  it("follows the spec table", () => {
    expect(resolveTarget({ ...none, inEditor: true, editorConnected: true })).toEqual({ kind: "editor" });
    expect(resolveTarget({ ...none, termId: 3 })).toEqual({ kind: "terminal", id: 3 });
    expect(resolveTarget({ ...none, isTextInput: true })).toEqual({ kind: "input" });
    expect(resolveTarget(none)).toEqual({ kind: "today" });
  });
  it("sends text to Today when the editor is gone", () => {
    expect(resolveTarget({ ...none, inEditor: true, editorConnected: false })).toEqual({ kind: "today" });
  });
});

describe("terminalText", () => {
  it("never contains a newline, so nothing runs", () => {
    expect(terminalText("ls\n-la\r\n")).toBe("ls -la");
    expect(terminalText("a\r\rb")).toBe("a b");
    expect(terminalText("x\n")).not.toMatch(/[\r\n]$/);
  });
});

describe("joinText", () => {
  it("adds one space only when needed", () => {
    expect(joinText("", "Hi")).toBe("Hi");
    expect(joinText("word", "Hi")).toBe(" Hi");
    expect(joinText("word ", "Hi")).toBe("Hi");
    expect(joinText("line\n", "Hi")).toBe("Hi");
  });
});

describe("matchesShortcut", () => {
  const ev = { key: " ", code: "Space", altKey: true, metaKey: false, ctrlKey: false, shiftKey: false };
  it("matches Alt+Space exactly", () => {
    expect(matchesShortcut(ev, "Alt+Space")).toBe(true);
    expect(matchesShortcut({ ...ev, metaKey: true }, "Alt+Space")).toBe(false);
    expect(matchesShortcut({ ...ev, altKey: false }, "Alt+Space")).toBe(false);
  });
  it("matches letter shortcuts by code (Option changes e.key)", () => {
    const d = { key: "∂", code: "KeyD", altKey: false, metaKey: true, ctrlKey: false, shiftKey: true };
    expect(matchesShortcut(d, "CmdOrCtrl+Shift+D")).toBe(true);
    expect(matchesShortcut({ ...d, shiftKey: false }, "CmdOrCtrl+Shift+D")).toBe(false);
  });
});
