import { describe, expect, it } from "vitest";
import { tickerKey } from "./tickerNews";

describe("tickerKey", () => {
  it("is the same for any order and drops duplicates", () => {
    expect(tickerKey(["VOO", "AAPL", "VOO"])).toBe("AAPL,VOO");
    expect(tickerKey(["AAPL", "VOO"])).toBe(tickerKey(["VOO", "AAPL"]));
    expect(tickerKey([])).toBe("");
  });
});
