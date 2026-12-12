import { describe, expect, it } from "vitest";
import { parseEntries, formatCents } from "./parse";

const TODAY = new Date(2026, 10, 8); // Sunday, Nov 8 2026
const ACCOUNTS = ["Chase checking", "Amex Gold", "Discover"];
const p = (text: string) => parseEntries(text, ACCOUNTS, TODAY);

describe("parseEntries", () => {
  it("the spec example: two purchases, dates and cards", () => {
    expect(p("Target $23.40 on Chase November 3rd, Uber $18 on Amex yesterday")).toEqual([
      { day: "2026-11-03", item: "Target", cents: 2340, account: "Chase checking", owed_by: "" },
      { day: "2026-11-07", item: "Uber", cents: 1800, account: "Amex Gold", owed_by: "" },
    ]);
  });
  it("a piece with no price joins the next one", () => {
    expect(p("Coffee, $4.50, Amex Gold card.")).toEqual([
      { day: "2026-11-08", item: "Coffee", cents: 450, account: "Amex Gold", owed_by: "" },
    ]);
  });
  it("spoken prices", () => {
    expect(p("lunch 12 dollars")[0].cents).toBe(1200);
    expect(p("tea 4 dollars and 50 cents")[0].cents).toBe(450);
    expect(p("socks 7.99")[0].cents).toBe(799);
    expect(p("I spent $1,250 on rent")[0]).toMatchObject({ cents: 125000, item: "Rent" });
    expect(p("parking 6")[0].cents).toBe(600);
  });
  it("drops words said while thinking", () => {
    expect(p("Um, so I got, like, a coffee for, uh, $5 on Amex")).toEqual([
      { day: "2026-11-08", item: "Coffee", cents: 500, account: "Amex Gold", owed_by: "" },
    ]);
    expect(p("okay so basically I just bought the groceries you know 42 dollars")[0]).toMatchObject({
      item: "Groceries",
      cents: 4200,
    });
    expect(p("ummm hmm lunch at Sushi Place $30")[0].item).toBe("Lunch at Sushi Place");
  });
  it("who owes the money", () => {
    expect(p("lunch $24, Sam owes me")).toEqual([
      { day: "2026-11-08", item: "Lunch", cents: 2400, account: "", owed_by: "Sam" },
    ]);
    expect(p("concert tickets 80 dollars owed by maria")[0]).toMatchObject({ item: "Concert tickets", owed_by: "Maria" });
    expect(p("um so dinner $60 on Amex and Jo will pay me back")[0]).toMatchObject({
      item: "Dinner",
      cents: 6000,
      account: "Amex Gold",
      owed_by: "Jo",
    });
    expect(p("coffee $5")[0].owed_by).toBe("");
    expect(p("lunch $20 he owes me")[0].owed_by).toBe("");
  });
  it("days: weekday is the most recent one, today included; future dates mean last year", () => {
    expect(p("gas $40 on Friday")[0].day).toBe("2026-11-06");
    expect(p("gas $40 Sunday")[0].day).toBe("2026-11-08");
    expect(p("gas $40 Nov 2")[0].day).toBe("2026-11-02");
    expect(p("gas $40 11/1")[0].day).toBe("2026-11-01");
    expect(p("gas $40 December 20th")[0].day).toBe("2025-12-20");
  });
  it("a bare number in a date is not the price", () => {
    expect(p("books $30 November 3")[0]).toMatchObject({ cents: 3000, day: "2026-11-03", item: "Books" });
  });
  it("account by first word, with filler words", () => {
    expect(p("bought shoes for $80 with my discover card")[0]).toMatchObject({
      item: "Shoes",
      account: "Discover",
    });
    expect(p("pizza $20")[0].account).toBe("");
  });
  it("no product or no price is reported, not guessed", () => {
    expect(p("$12 on Chase")[0].item).toBe("");
    expect(p("coffee on Amex")).toEqual([
      { day: "2026-11-08", item: "Coffee", cents: 0, account: "Amex Gold", owed_by: "" },
    ]);
    expect(p("   ")).toEqual([]);
  });
});

describe("formatCents", () => {
  it("dollars with commas", () => {
    expect(formatCents(125050)).toBe("$1,250.50");
    expect(formatCents(400)).toBe("$4.00");
  });
});
