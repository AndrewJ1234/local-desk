import { describe, expect, it } from "vitest";
import { previewText } from "./NotePicker";

describe("previewText", () => {
  it("drops front matter", () => expect(previewText("---\ntags: [a]\n---\n\n# Hi\nbody")).toBe("# Hi\nbody"));
  it("keeps a note without front matter", () => expect(previewText("# Hi")).toBe("# Hi"));
  it("keeps text when front matter never closes", () => expect(previewText("---\nx")).toBe("---\nx"));
  it("caps at 4000 characters", () => expect(previewText("a".repeat(5000))).toHaveLength(4000));
});
