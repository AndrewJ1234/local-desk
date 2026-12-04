import { describe, expect, it, vi } from "vitest";
import { summarizeInTurn, tickerKey, type Summary } from "./tickerNews";

describe("tickerKey", () => {
  it("is the same for any order and drops duplicates", () => {
    expect(tickerKey(["VOO", "AAPL", "VOO"])).toBe("AAPL,VOO");
    expect(tickerKey(["AAPL", "VOO"])).toBe(tickerKey(["VOO", "AAPL"]));
    expect(tickerKey([])).toBe("");
  });
});

describe("summarizeInTurn", () => {
  const rows = [
    { ticker: "AAPL", pct: -2 },
    { ticker: "NVDA", pct: 1 },
  ];

  it("asks one ticker at a time, in order", async () => {
    const log: string[] = [];
    const ask = async (t: string) => {
      log.push(`start ${t}`);
      await Promise.resolve();
      log.push(`end ${t}`);
      return `${t} line`;
    };
    const got: Record<string, Summary> = {};
    await summarizeInTurn(rows, ask, (t, s) => (got[t] = s), () => false);
    expect(log).toEqual(["start AAPL", "end AAPL", "start NVDA", "end NVDA"]);
    expect(got).toEqual({ AAPL: { text: "AAPL line" }, NVDA: { text: "NVDA line" } });
  });

  it("drops a reply that comes after the list went stale, and asks no more", async () => {
    let stale = false;
    const asked: string[] = [];
    const ask = async (t: string) => {
      asked.push(t);
      stale = true; // the holdings changed while the model ran
      return "late";
    };
    const put = vi.fn();
    await summarizeInTurn(rows, ask, put, () => stale);
    expect(put).not.toHaveBeenCalled();
    expect(asked).toEqual(["AAPL"]);
  });

  it("shows the first error once and stops", async () => {
    const ask = vi.fn().mockRejectedValue("Start Ollama for summaries.");
    const got: Record<string, Summary> = {};
    await summarizeInTurn(rows, ask, (t, s) => (got[t] = s), () => false);
    expect(ask).toHaveBeenCalledTimes(1);
    expect(got).toEqual({ AAPL: { text: "Start Ollama for summaries.", error: true } });
  });
});
