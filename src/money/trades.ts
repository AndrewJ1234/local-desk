// Spoken or typed trades → rows (spec 2026-11-08 step 5 part 2). Company names become tickers
// here, on the Mac; nothing the owner says is ever searched online.
import { SPLIT, takeAccount, takeDay } from "./parse";

export interface TradeDraft {
  /** `YYYY-MM-DD HH:MM`, local time. */
  at: string;
  kind: "buy" | "sell" | null;
  /** "" = not found. */
  ticker: string;
  /** 0 = not found. */
  shares: number;
  priceCents: number;
  account: string;
}

// ponytail: fixed list of common US names; add more here, or say the ticker.
const NAMES: Record<string, string> = {
  apple: "AAPL", microsoft: "MSFT", nvidia: "NVDA", amazon: "AMZN", google: "GOOGL", alphabet: "GOOGL",
  meta: "META", facebook: "META", tesla: "TSLA", netflix: "NFLX", amd: "AMD", intel: "INTC",
  broadcom: "AVGO", oracle: "ORCL", salesforce: "CRM", adobe: "ADBE", palantir: "PLTR", coinbase: "COIN",
  uber: "UBER", airbnb: "ABNB", shopify: "SHOP", spotify: "SPOT", disney: "DIS", nike: "NKE",
  starbucks: "SBUX", costco: "COST", walmart: "WMT", target: "TGT", "coca-cola": "KO", coke: "KO",
  pepsi: "PEP", "mcdonald's": "MCD", mcdonalds: "MCD", berkshire: "BRK-B", jpmorgan: "JPM", visa: "V",
  mastercard: "MA", paypal: "PYPL", boeing: "BA", ford: "F", "general motors": "GM",
  "johnson & johnson": "JNJ", pfizer: "PFE", "eli lilly": "LLY", lilly: "LLY", exxon: "XOM",
  chevron: "CVX", verizon: "VZ", ibm: "IBM", qualcomm: "QCOM", tsmc: "TSM", "taiwan semiconductor": "TSM",
  micron: "MU", "s&p 500": "VOO", "s&p": "VOO", "s and p 500": "VOO", "s and p": "VOO",
  "total market": "VTI", nasdaq: "QQQ",
};
const NOT_TICKERS = new Set(["I", "A", "AM", "PM", "AT", "ON"]);
const pad = (n: number) => String(n).padStart(2, "0");

function takeTime(s: string): [string | null, string] {
  const m = s.match(/\bat\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)/i);
  if (!m || Number(m[1]) > 12 || Number(m[2] ?? 0) > 59) return [null, s];
  const h = (Number(m[1]) % 12) + (m[3].toLowerCase().startsWith("p") ? 12 : 0);
  return [`${pad(h)}:${m[2] ?? "00"}`, s.replace(m[0], " ")];
}

function takeTicker(s: string, held: string[]): [string, string] {
  const names = Object.keys(NAMES).sort((a, b) => b.length - a.length);
  for (const n of names) {
    const re = new RegExp(`(?<![\\w&])${n.replace(/[.*+?^${}()|[\]\\&]/g, "\\$&")}(?![\\w&])`, "i");
    if (re.test(s)) return [NAMES[n], s.replace(re, " ")];
  }
  for (const t of held) {
    const re = new RegExp(`\\b${t.replace(/[.-]/g, "\\$&")}\\b`, "i");
    if (re.test(s)) return [t, s.replace(re, " ")];
  }
  const caps = s.match(/\b[A-Z]{1,5}(?:[.-][A-Z])?\b/g)?.find((w) => !NOT_TICKERS.has(w));
  return caps ? [caps, s.replace(caps, " ")] : ["", s];
}

function parseTrade(text: string, accounts: string[], held: string[], now: Date): TradeDraft {
  const [time, a] = takeTime(text);
  const [day, b] = takeDay(a, now);
  const [account, c] = takeAccount(b, accounts);
  const [ticker, d] = takeTicker(c, held);
  const kind = /\b(sold|sell)\b/i.test(d) ? "sell" : /\b(bought|buy)\b/i.test(d) ? "buy" : null;
  const shares = Number(d.match(/\b(?:bought|sold|buy|sell)\s+(\d+(?:\.\d+)?)/i)?.[1] ?? d.match(/(\d+(?:\.\d+)?)\s+shares?\b/i)?.[1] ?? 0);
  const price = d.match(/\bat\s+\$?\s?(\d[\d,]*(?:\.\d{1,2})?)/i) ?? d.match(/\$\s?(\d[\d,]*(?:\.\d{1,2})?)/);
  const priceCents = price ? Math.round(Number(price[1].replace(/,/g, "")) * 100) : 0;
  const at = `${day} ${time ?? `${pad(now.getHours())}:${pad(now.getMinutes())}`}`;
  return { at, kind, ticker, shares, priceCents, account };
}

export function parseTrades(text: string, accounts: string[], held: string[], now: Date): TradeDraft[] {
  const pieces: string[] = [];
  for (const piece of text.split(SPLIT).filter((x) => x.trim())) {
    // A piece with no "bought"/"sold" belongs to the trade before it ("…, on Fidelity").
    if (!/\b(bought|sold|buy|sell)\b/i.test(piece) && pieces.length) pieces[pieces.length - 1] += ` ${piece}`;
    else pieces.push(piece);
  }
  return pieces.map((p) => parseTrade(p, accounts, held, now));
}
