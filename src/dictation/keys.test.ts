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

const tap = (t: number) => {
  d.onKeyDown(ev("AltRight", t, { alt: true }), "RightAlt");
  d.onKeyUp(ev("AltRight", t + 80));
};

describe("right Option alone", () => {
  it("double-tap starts, one tap stops", () => {
    tap(0);
    expect(api.dictationStart).not.toHaveBeenCalled();
    tap(200);
    expect(api.dictationStart).toHaveBeenCalledOnce();
    tap(3000);
    expect(api.dictationStop).toHaveBeenCalledOnce();
  });

  it("two taps far apart do nothing", () => {
    tap(0);
    tap(1000);
    expect(api.dictationStart).not.toHaveBeenCalled();
  });

  it("a hold is not a tap", () => {
    tap(0);
    d.onKeyDown(ev("AltRight", 200, { alt: true }), "RightAlt");
    d.onKeyUp(ev("AltRight", 900));
    expect(api.dictationStart).not.toHaveBeenCalled();
  });

  it("right Option + a letter types, never dictates", () => {
    tap(0);
    d.onKeyDown(ev("AltRight", 200, { alt: true }), "RightAlt");
    d.onKeyDown(ev("KeyE", 230, { alt: true }), "RightAlt");
    d.onKeyUp(ev("AltRight", 260));
    expect(api.dictationStart).not.toHaveBeenCalled();
  });

  it("left Option does nothing", () => {
    for (const t of [0, 200]) {
      d.onKeyDown(ev("AltLeft", t, { alt: true }), "RightAlt");
      d.onKeyUp(ev("AltLeft", t + 80));
    }
    expect(api.dictationStart).not.toHaveBeenCalled();
  });
});
