import { describe, expect, it } from "vitest";
import { markerId, shouldSend, taskText, tickDone, withMarker } from "./noteTask";

describe("noteTask helpers", () => {
  it("taskText extracts open task text", () => {
    expect(taskText("- [ ] call mom fri 6pm")).toBe("call mom fri 6pm");
    expect(taskText("  - [ ] x <!-- reminder:AB-1 -->")).toBe("x");
    expect(taskText("- [x] done")).toBeNull();
    expect(taskText("plain")).toBeNull();
  });
  it("markerId reads the id", () => {
    expect(markerId("- [ ] x <!-- reminder:AB-1 -->")).toBe("AB-1");
    expect(markerId("- [ ] x")).toBeNull();
  });
  it("withMarker appends the marker", () => {
    expect(withMarker("- [ ] x", "AB-1")).toBe("- [ ] x <!-- reminder:AB-1 -->");
  });
  it("shouldSend classifies a line", () => {
    expect(shouldSend("- [ ] x <!-- reminder:AB-1 -->")).toBe("already");
    expect(shouldSend("- [ ] x")).toBe("send");
    expect(shouldSend("plain")).toBe("not-task");
  });
  it("tickDone ticks only matching ids", () => {
    const doc = "- [ ] a <!-- reminder:1 -->\n- [ ] b <!-- reminder:2 -->\n- [ ] c";
    expect(tickDone(doc, new Set(["2"]))).toBe(
      "- [ ] a <!-- reminder:1 -->\n- [x] b <!-- reminder:2 -->\n- [ ] c",
    );
    expect(tickDone(doc, new Set(["9"]))).toBe(doc);
  });
});
