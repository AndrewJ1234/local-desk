import { describe, expect, it } from "vitest";
import { IDLE, ptt, type PttState } from "./ptt";

function run(events: Parameters<typeof ptt>[1][]) {
  let s: PttState = IDLE;
  return events.map((e) => {
    const r = ptt(s, e);
    s = r.state;
    return r.action;
  });
}

describe("ptt", () => {
  it("tap starts, second tap stops", () => {
    expect(
      run([
        { type: "down", t: 0, repeat: false },
        { type: "up", t: 100 },
        { type: "down", t: 2000, repeat: false },
        { type: "up", t: 2100 },
      ]),
    ).toEqual(["start", null, "stop", null]);
  });
  it("hold talks while held, release stops; key repeat is ignored", () => {
    expect(
      run([
        { type: "down", t: 0, repeat: false },
        { type: "down", t: 300, repeat: true },
        { type: "down", t: 600, repeat: true },
        { type: "up", t: 900 },
      ]),
    ).toEqual(["start", null, null, "stop"]);
  });
  it("an up without a down does nothing", () => {
    expect(run([{ type: "up", t: 5 }])).toEqual([null]);
  });
});
