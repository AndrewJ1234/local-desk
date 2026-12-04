import { describe, expect, it } from "vitest";
import { normaliseTarget } from "./HabitEdit";

describe("normaliseTarget", () => {
  it("keeps only the site name for sites, app names as typed", () => {
    expect(normaliseTarget(" https://www.X.com/home?a=1 ")).toBe("x.com");
    expect(normaliseTarget("instagram.com")).toBe("instagram.com");
    expect(normaliseTarget("Code")).toBe("Code");
    expect(normaliseTarget("Visual Studio Code")).toBe("Visual Studio Code");
  });
});
