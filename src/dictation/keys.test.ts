import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../lib/api", () => ({ dictationStart: vi.fn(() => new Promise(() => {})), dictationStop: vi.fn() }));
vi.mock("../shell/actions", () => ({ shell: {} }));
vi.mock("../shell/panes", () => ({ openPane: vi.fn() }));

import * as api from "../lib/api";

type Mod = typeof import("./Dictation");
let d: Mod;

const ev = (code: string, t: number, o: { alt?: boolean; repeat?: boolean } = {}) =>
  ({
    key: code === "Space" ? " " : code, code, altKey: o.alt ?? false, metaKey: false, ctrlKey: false, shiftKey: false,
    repeat: o.repeat ?? false, timeStamp: t, preventDefault: vi.fn(), stopPropagation: vi.fn(),
  }) as unknown as KeyboardEvent & { preventDefault: ReturnType<typeof vi.fn> };

beforeEach(async () => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  vi.resetModules(); // fresh key state per test
  d = await import("./Dictation");
  vi.stubGlobal("document", { activeElement: null });
  vi.stubGlobal("HTMLTextAreaElement", class {});
  vi.stubGlobal("HTMLInputElement", class {});
});

describe("Alt+Space", () => {
  it("swallows Space repeats after Option is let go, so the page does not scroll", () => {
    d.onKeyDown(ev("Space", 0, { alt: true }), "Alt+Space");
    const repeat = ev("Space", 50, { repeat: true });
    d.onKeyDown(repeat, "Alt+Space");
    expect(repeat.preventDefault).toHaveBeenCalled();
  });
});

describe("right Option alone", () => {
  it("hold talks until release", () => {
    d.onKeyDown(ev("AltRight", 0, { alt: true }), "RightAlt");
    vi.advanceTimersByTime(200);
    expect(api.dictationStart).toHaveBeenCalledOnce();
    d.onKeyUp(ev("AltRight", 900));
    expect(api.dictationStop).toHaveBeenCalledOnce();
  });

  it("tap starts, next tap stops", () => {
    d.onKeyDown(ev("AltRight", 0, { alt: true }), "RightAlt");
    d.onKeyUp(ev("AltRight", 100));
    expect(api.dictationStart).toHaveBeenCalledOnce();
    expect(api.dictationStop).not.toHaveBeenCalled();
    d.onKeyDown(ev("AltRight", 2000, { alt: true }), "RightAlt");
    d.onKeyUp(ev("AltRight", 2100));
    expect(api.dictationStop).toHaveBeenCalledOnce();
  });

  it("right Option + a letter types, never dictates", () => {
    d.onKeyDown(ev("AltRight", 0, { alt: true }), "RightAlt");
    d.onKeyDown(ev("KeyE", 50, { alt: true }), "RightAlt");
    vi.advanceTimersByTime(1000);
    d.onKeyUp(ev("AltRight", 1100));
    expect(api.dictationStart).not.toHaveBeenCalled();
  });

  it("right Option held, then a letter: the started session is cancelled", () => {
    d.onKeyDown(ev("AltRight", 0, { alt: true }), "RightAlt");
    vi.advanceTimersByTime(250);
    expect(api.dictationStart).toHaveBeenCalledOnce();
    d.onKeyDown(ev("KeyE", 250, { alt: true }), "RightAlt");
    expect(api.dictationStop).toHaveBeenCalledOnce();
    d.onKeyUp(ev("AltRight", 400));
    expect(api.dictationStop).toHaveBeenCalledOnce();
  });

  it("left Option does nothing", () => {
    d.onKeyDown(ev("AltLeft", 0, { alt: true }), "RightAlt");
    vi.advanceTimersByTime(1000);
    d.onKeyUp(ev("AltLeft", 1100));
    expect(api.dictationStart).not.toHaveBeenCalled();
  });
});
