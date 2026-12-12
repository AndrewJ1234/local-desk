import { describe, expect, it, vi } from "vitest";

vi.mock("../lib/api", () => ({ dictationStart: vi.fn(() => new Promise(() => {})), dictationStop: vi.fn() }));
vi.mock("../shell/actions", () => ({ shell: {} }));
vi.mock("../shell/panes", () => ({ openPane: vi.fn() }));

import { onKeyDown } from "./Dictation";

const ev = (altKey: boolean, repeat: boolean) => ({
  key: " ", code: "Space", altKey, metaKey: false, ctrlKey: false, shiftKey: false, repeat, timeStamp: 0,
  preventDefault: vi.fn(), stopPropagation: vi.fn(),
});

describe("dictation keydown", () => {
  it("swallows Space repeats after Option is let go, so the page does not scroll", () => {
    vi.stubGlobal("document", { activeElement: null });
    vi.stubGlobal("HTMLTextAreaElement", class {});
    vi.stubGlobal("HTMLInputElement", class {});
    onKeyDown(ev(true, false) as unknown as KeyboardEvent, "Alt+Space");
    const repeat = ev(false, true);
    onKeyDown(repeat as unknown as KeyboardEvent, "Alt+Space");
    expect(repeat.preventDefault).toHaveBeenCalled();
  });
});
