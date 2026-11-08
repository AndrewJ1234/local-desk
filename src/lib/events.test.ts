import { beforeAll, describe, expect, it } from "vitest";
import { emit, on } from "./events";

beforeAll(() => {
  // Tests run in Node; an EventTarget stands in for the window.
  (globalThis as { window?: EventTarget }).window ??= new EventTarget();
});

describe("app events", () => {
  it("listeners hear their event until they stop", () => {
    let n = 0;
    const off = on("money-log", () => n++);
    emit("money-log");
    emit("habits-changed");
    off();
    emit("money-log");
    expect(n).toBe(1);
  });
});
