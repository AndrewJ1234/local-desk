// Spoken or typed purchases → rows (spec 2026-11-08 step 5 §3). Plain rules, pure, on the Mac.
import { iso } from "../habits/stats";

export interface Draft {
  day: string;
  item: string;
  /** 0 = no price found; the view blocks saving. */
  cents: number;
  account: string;
  /** Who owes the owner this money; "" = nobody. */
  owed_by: string;
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const FILLER = new Set([
  "i", "spent", "paid", "bought", "got", "grabbed", "had", "for", "on", "at", "with", "my", "from", "using", "and",
  "a", "an", "the", "some",
]);
// Words said while thinking, dropped anywhere (with a comma after them) before parsing.
const SPOKEN = /\b(?:u+m+|u+h+|uhm|hmm+|like|so|okay|basically|actually|literally|just|you know|i mean|kind of|sort of)\b,?/gi;

// "$4.50" | "4 dollars and 50 cents" | "7.99"
const PRICE =
  /\$\s?(\d[\d,]*)(?:\.(\d{1,2}))?|\b(\d[\d,]*)(?:\.(\d{1,2}))?\s*(?:dollars?|bucks)(?:\s+(?:and\s+)?(\d{1,2})\s*cents?)?|\b(\d+)\.(\d{2})\b/i;
// Split at . ; , new line and " and ", but not inside 4.50, 1,250 or "and 50 cents".
export const SPLIT = /\s*(?:[.;,\n](?!\d)|\band\b(?!\s*\d{1,2}\s*cents?))\s*/i;

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function takeDay(s: string, today: Date): [string, string] {
  const back = (n: number) => iso(new Date(today.getFullYear(), today.getMonth(), today.getDate() - n));
  const md = (m: number, d: number): string | null => {
    let date = new Date(today.getFullYear(), m, d);
    if (date.getMonth() !== m) return null; // Feb 30
    if (date > today) date = new Date(today.getFullYear() - 1, m, d);
    return iso(date);
  };
  const rules: [RegExp, (m: RegExpMatchArray) => string | null][] = [
    [/\b(?:on\s+)?today\b/i, () => back(0)],
    [/\b(?:on\s+)?yesterday\b/i, () => back(1)],
    [
      /\b(?:on\s+|last\s+)?(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/i,
      (m) => back((today.getDay() - WEEKDAYS.indexOf(m[1].toLowerCase()) + 7) % 7),
    ],
    [
      /\b(?:on\s+)?(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?\b/i,
      (m) => md(MONTHS.indexOf(m[1].toLowerCase()), Number(m[2])),
    ],
    [/\b(?:on\s+)?(\d{1,2})\/(\d{1,2})\b/, (m) => md(Number(m[1]) - 1, Number(m[2]))],
  ];
  for (const [re, day] of rules) {
    const m = s.match(re);
    const d = m && day(m);
    if (m && d) return [d, s.replace(m[0], " ")];
  }
  return [back(0), s];
}

function takePrice(s: string): [number, string] {
  const dollars = (d: string) => Number(d.replace(/,/g, "")) * 100;
  const c = (x: string | undefined) => (x ? Number(x.padEnd(2, "0")) : 0);
  const m = s.match(PRICE);
  if (m) {
    const cents = m[1] ? dollars(m[1]) + c(m[2]) : m[3] ? dollars(m[3]) + c(m[4] ?? m[5]) : dollars(m[6]) + c(m[7]);
    return [cents, s.replace(m[0], " ")];
  }
  const bare = s.match(/\b\d{1,7}\b/);
  return bare ? [dollars(bare[0]), s.replace(bare[0], " ")] : [0, s];
}

export function takeAccount(s: string, accounts: string[]): [string, string] {
  const byLength = [...accounts].sort((a, b) => b.length - a.length);
  const firstWords = byLength.map((a) => [a, a.split(/\s+/)[0]] as const).filter(([, w]) => w.length >= 3);
  for (const [name, words] of [...byLength.map((a) => [a, a] as const), ...firstWords]) {
    const re = new RegExp(`(?:\\b(?:on|with|from|using)\\s+(?:my\\s+)?)?\\b${escape(words)}\\b(?:\\s+(?:card|account))?`, "i");
    const m = s.match(re);
    if (m) return [name, s.replace(m[0], " ")];
  }
  return ["", s];
}

// "Sam owes me" | "owed by Sam" | "Sam will pay me back"
const NAME = "([A-Za-z][\\w'-]*)";
const OWED = new RegExp(
  `\\bowed\\s+by\\s+${NAME}|\\b${NAME}\\s+owes(?:\\s+me)?\\b|\\b${NAME}\\s+(?:will\\s+|'ll\\s+)?pays?\\s+me\\s+back\\b`,
  "i",
);

const NOT_NAMES = new Set(["he", "she", "they", "it", "you", "someone", "somebody", "everyone", "this", "that", "who"]);

function takeOwedBy(s: string): [string, string] {
  const m = s.match(OWED);
  const name = m && (m[1] ?? m[2] ?? m[3]);
  if (!m || !name || NOT_NAMES.has(name.toLowerCase())) return ["", s];
  return [name.charAt(0).toUpperCase() + name.slice(1), s.replace(m[0], " ")];
}

function cleanItem(s: string): string {
  const words = s.replace(/[^\p{L}\p{N}\s'&-]/gu, " ").split(/\s+/).filter(Boolean);
  while (words.length && FILLER.has(words[0].toLowerCase())) words.shift();
  while (words.length && FILLER.has(words[words.length - 1].toLowerCase())) words.pop();
  const item = words.join(" ");
  return item.charAt(0).toUpperCase() + item.slice(1);
}

function parsePiece(text: string, accounts: string[], today: Date): Draft {
  const [owed_by, o] = takeOwedBy(text);
  const [day, a] = takeDay(o, today);
  const [account, b] = takeAccount(a, accounts);
  const [cents, c] = takePrice(b);
  return { day, item: cleanItem(c), cents, account, owed_by };
}

export function parseEntries(text: string, accounts: string[], today: Date): Draft[] {
  const pieces: string[] = [];
  let pending = "";
  for (const piece of text.replace(SPOKEN, " ").split(SPLIT).filter((x) => x.trim())) {
    const d = parsePiece(piece, accounts, today);
    if (d.cents) {
      pieces.push(`${pending} ${piece}`);
      pending = "";
    } else if (!d.item && pieces.length && !pending) {
      pieces[pieces.length - 1] += ` ${piece}`; // "…, Amex card" or "…, yesterday"
    } else {
      pending += ` ${piece}`;
    }
  }
  if (pending.trim()) {
    if (pieces.length) pieces[pieces.length - 1] += pending;
    else pieces.push(pending);
  }
  return pieces.map((p) => parsePiece(p, accounts, today));
}

const USD = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
export const formatCents = (cents: number) => USD.format(cents / 100);
