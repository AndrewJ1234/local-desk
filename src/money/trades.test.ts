import { describe, expect, it } from "vitest";
import { parseTrades } from "./trades";

const NOW = new Date(2026, 10, 8, 15, 42); // Sunday, Nov 8 2026, 3:42 PM
const ACCOUNTS = ["Robinhood", "Fidelity"];
const p = (text: string, held: string[] = []) => parseTrades(text, ACCOUNTS, held, NOW);

describe("parseTrades", () => {
  it("the spec example", () => {
    expect(p("bought 3 shares of Apple at 190 on Robinhood yesterday at 2pm")).toEqual([
      { at: "2026-11-07 14:00", kind: "buy", ticker: "AAPL", shares: 3, priceCents: 19000, account: "Robinhood" },
    ]);
  });
  it("two trades in one sentence; no time means now", () => {
    expect(p("Sold 2 Tesla at $250.50, and bought 0.5 VOO at 541 on Fidelity.")).toEqual([
      { at: "2026-11-08 15:42", kind: "sell", ticker: "TSLA", shares: 2, priceCents: 25050, account: "" },
      { at: "2026-11-08 15:42", kind: "buy", ticker: "VOO", shares: 0.5, priceCents: 54100, account: "Fidelity" },
    ]);
  });
  it("tickers: names, spoken S&P, capital tickers, ones already held", () => {
    expect(p("bought 1 S&P 500 at 500")[0].ticker).toBe("VOO");
    expect(p("bought 4 PLTR at 25")[0].ticker).toBe("PLTR");
    expect(p("bought 10 sofi at 9", ["SOFI"])[0].ticker).toBe("SOFI");
    expect(p("bought 2 shares of Berkshire at 470")[0].ticker).toBe("BRK-B");
  });
  it("time words", () => {
    expect(p("bought 1 Nvidia at 120 on November 3rd at 9:31 am")[0].at).toBe("2026-11-03 09:31");
    expect(p("sold 1 Nvidia at 130 at 12pm today")[0].at).toBe("2026-11-08 12:00");
  });
  it("missing pieces stay empty; a future time is not guessed away", () => {
    expect(p("bought Apple")[0]).toMatchObject({ kind: "buy", ticker: "AAPL", shares: 0, priceCents: 0 });
    expect(p("3 of something at 10")[0]).toMatchObject({ kind: null, ticker: "" });
    expect(p("  ")).toEqual([]);
  });
});
