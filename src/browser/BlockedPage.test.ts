import { describe, expect, it } from "vitest";
import { blockedText } from "./BlockedPage";

describe("blocked page", () => {
  it("names the threat and the host", () => {
    expect(blockedText("malware", "evil.com").title).toMatch(/malware/);
    expect(blockedText("phishing", "evil.com").title).toMatch(/scam/);
    expect(blockedText("phishing", "evil.com").why).toContain("evil.com");
  });
});
