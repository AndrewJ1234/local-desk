import { describe, expect, it } from "vitest";
import { Text } from "@codemirror/state";
import { attachLine, attachmentLinkOf, linesAfter } from "./attachments";

describe("attachLine", () => {
  it("finds an image or a file alone on its line", () => {
    expect(attachLine("![](attachments/Pasted%20image.png)")).toEqual({
      kind: "image",
      link: "attachments/Pasted%20image.png",
      name: "Pasted image.png",
    });
    expect(attachLine("  [Report (Q3).pdf](../attachments/Report%20%28Q3%29.pdf) ")).toEqual({
      kind: "file",
      link: "../attachments/Report%20%28Q3%29.pdf",
      name: "Report (Q3).pdf",
    });
  });

  it("ignores remote, absolute and non-attachment links, and text around them", () => {
    expect(attachLine("![](https://example.com/x.png)")).toBeNull();
    expect(attachLine("![](file:///etc/x.png)")).toBeNull();
    expect(attachLine("![](/etc/x.png)")).toBeNull();
    expect(attachLine("[Trip](Trip.md)")).toBeNull(); // a note link is not a file row
    expect(attachLine("see ![](attachments/x.png)")).toBeNull();
    expect(attachLine("- [ ] task")).toBeNull();
  });
});

describe("linesAfter", () => {
  it("fills an empty line, else starts a new line after the current one", () => {
    const empty = Text.of(["a", "", "b"]);
    expect(linesAfter(empty, 2, ["![](x.png)"])).toEqual({
      changes: { from: 2, insert: "![](x.png)" },
      selection: { anchor: 12 },
    });
    const text = Text.of(["hello world"]);
    expect(linesAfter(text, 3, ["![](x.png)", "[a.pdf](attachments/a.pdf)"])).toEqual({
      changes: { from: 11, insert: "\n![](x.png)\n[a.pdf](attachments/a.pdf)" },
      selection: { anchor: 11 + 38 },
    });
  });
});

describe("attachmentLinkOf", () => {
  it("turns a notes-folder attachment into a note and link Rust accepts", () => {
    expect(attachmentLinkOf({ path: "/d/notes/attachments/a b%.pdf", rel: "attachments/a b%.pdf", root: "notes", base: "/d" })).toEqual({
      note: "/d/notes/_.md",
      link: "attachments/a%20b%25.pdf",
    });
  });

  it("is null for notes, project files and other folders", () => {
    expect(attachmentLinkOf({ path: "/d/notes/Trip.md", rel: "Trip.md", root: "notes", base: "/d" })).toBeNull();
    expect(attachmentLinkOf({ path: "/p/attachments/x.png", rel: "attachments/x.png", root: "project", base: "/d" })).toBeNull();
    expect(attachmentLinkOf({ path: "/d/notes/pics/x.png", rel: "pics/x.png", root: "notes", base: "/d" })).toBeNull();
  });
});
