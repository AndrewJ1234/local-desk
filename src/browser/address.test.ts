import { describe, expect, it } from "vitest";
import { displayAddress, sealOf, searchWords } from "./address";

describe("searchWords", () => {
  it("reads the words of DuckDuckGo, Google and Bing searches", () => {
    expect(searchWords("https://duckduckgo.com/?q=rust+lang")).toBe("rust lang");
    expect(searchWords("https://www.google.co.uk/search?q=a%26b")).toBe("a&b");
    expect(searchWords("https://www.bing.com/search?q=x")).toBe("x");
  });
  it("ignores other pages on those sites and look-alike hosts", () => {
    expect(searchWords("https://duckduckgo.com/about")).toBeNull();
    expect(searchWords("https://google.com/maps?q=x")).toBeNull();
    expect(searchWords("https://notgoogle.com/search?q=x")).toBeNull();
    expect(searchWords("not a url")).toBeNull();
  });
});

describe("displayAddress", () => {
  it("shows the host without www, or the search words", () => {
    expect(displayAddress("https://www.github.com/a/b")).toBe("github.com");
    expect(displayAddress("https://duckduckgo.com/?q=rust")).toBe("rust");
  });
  it("is empty for no page", () => {
    expect(displayAddress("about:blank")).toBe("");
    expect(displayAddress("")).toBe("");
  });
});

describe("sealOf", () => {
  it("marks https secure and http insecure", () => {
    expect(sealOf("https://a.com")).toBe("secure");
    expect(sealOf("http://a.com")).toBe("insecure");
    expect(sealOf("about:blank")).toBeNull();
    expect(sealOf("")).toBeNull();
  });
});
