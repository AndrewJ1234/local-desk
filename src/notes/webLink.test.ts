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

  it("keeps balanced parentheses in a markdown url", () => {
    const t = "[w](https://en.wikipedia.org/wiki/Foo_(bar))";
    expect(webLinkAt(t, 1)).toBe("https://en.wikipedia.org/wiki/Foo_(bar)");
    expect(webLinkAt(t, 20)).toBe("https://en.wikipedia.org/wiki/Foo_(bar)");
  });
  it("strips trailing punctuation from bare urls", () => {
    expect(webLinkAt("see https://a.com.", 6)).toBe("https://a.com");
    expect(webLinkAt("see https://a.com, ok", 6)).toBe("https://a.com");
    expect(webLinkAt("see https://a.com.", 17)).toBeNull();
  });
  it("ignores a markdown link title", () => {
    const t = '[x](https://a.com "t")';
    expect(webLinkAt(t, 1)).toBe("https://a.com");
    expect(webLinkAt(t, 8)).toBe("https://a.com");
  });
  it("uses the clicked character: end is outside, next link starts there", () => {
    expect(webLinkAt("[x](https://a.com)", 18)).toBeNull();
    const t = "<https://a.com><https://b.com>";
    expect(webLinkAt(t, 14)).toBe("https://a.com");
    expect(webLinkAt(t, 15)).toBe("https://b.com");
  });
  it("scheme check is case-insensitive and strict", () => {
    expect(webLinkAt("[x](JAVASCRIPT:alert(1))", 2)).toBeNull();
    expect(webLinkAt("<JAVASCRIPT:alert(1)>", 5)).toBeNull();
    expect(webLinkAt("[x](data:text/html,hi)", 2)).toBeNull();
    expect(webLinkAt("HTTPS://A.COM", 3)).toBe("HTTPS://A.COM");
  });
});
