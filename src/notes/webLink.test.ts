import { describe, expect, it } from "vitest";
import { webLinkAt } from "./webLink";

describe("webLinkAt", () => {
  const md = "see [site](https://a.com/x) ok";
  it("markdown link, on text or url", () => {
    expect(webLinkAt(md, md.indexOf("site"))).toBe("https://a.com/x");
    expect(webLinkAt(md, md.indexOf("a.com"))).toBe("https://a.com/x");
  });
  it("autolink", () => {
    const t = "go <http://b.org/p> now";
    expect(webLinkAt(t, 6)).toBe("http://b.org/p");
  });
  it("bare url ends at space or closer", () => {
    const t = "(https://c.net/q?a=1) and https://d.io/z";
    expect(webLinkAt(t, 5)).toBe("https://c.net/q?a=1");
    expect(webLinkAt(t, t.indexOf("d.io"))).toBe("https://d.io/z");
  });
  it("outside a link", () => {
    expect(webLinkAt(md, 1)).toBeNull();
    expect(webLinkAt(md, md.length - 1)).toBeNull();
  });
  it("refuses other schemes and wiki links", () => {
    expect(webLinkAt("[x](file:///etc)", 2)).toBeNull();
    expect(webLinkAt("<javascript:alert(1)>", 5)).toBeNull();
    expect(webLinkAt("[[note]]", 3)).toBeNull();
  });
});
