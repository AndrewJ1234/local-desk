import { describe, expect, it } from "vitest";
import { errorText } from "./api";

describe("errorText", () => {
  it("reads Rust errors as the UI receives them", () => {
    expect(errorText({ Forbidden: "note already exists" })).toBe("note already exists");
    expect(errorText({ Io: "disk full" })).toBe("disk full");
    expect(errorText("NotFound")).toBe("NotFound");
    expect(errorText(new Error("boom"))).toBe("boom");
  });
});
