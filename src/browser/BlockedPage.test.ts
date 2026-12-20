import { describe, expect, it } from "vitest";
import { blockedText } from "./BlockedPage";

describe("blocked page", () => {
  it("names the threat and the host", () => {
    expect(blockedText("malware", "evil.com", true).title).toMatch(/malware/);
    expect(blockedText("phishing", "evil.com", true).title).toMatch(/scam/);
    expect(blockedText("phishing", "evil.com", true).why).toMatch(/^evil\.com is/);
  });
  it("after the first page, says the page tried to open it (it may be an iframe)", () => {
    expect(blockedText("malware", "evil.com", false).why).toMatch(/^This page tried to open evil\.com/);
  });
});

describe("no secure connection page", () => {
  it("names the host and offers http for this session", () => {
    const t = blockedText("insecure", "old.example", true);
    expect(t.title).toMatch(/no secure connection/);
    expect(t.why).toMatch(/^old\.example did not answer over https/);
    expect(t.anyway).toMatch(/^Load anyway/);
  });
});
