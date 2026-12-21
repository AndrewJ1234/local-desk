import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("../aboutMe/open", () => ({ openAboutMe: vi.fn() }));

const { UsedLine } = await import("./UsedLine");
const html = (status: { rules: number; cut: boolean } | null) => renderToStaticMarkup(<UsedLine status={status} />);

describe("UsedLine", () => {
  it("shows nothing without About me", () => {
    expect(html(null)).toBe("");
  });
  it("counts rules, singular", () => {
    expect(html({ rules: 1, cut: false })).toContain("Used About me · 1 rule<");
  });
  it("counts rules, plural", () => {
    expect(html({ rules: 3, cut: false })).toContain("Used About me · 3 rules<");
  });
  it("says when the note was cut", () => {
    expect(html({ rules: 3, cut: true })).toContain("Used About me (first 2,000 chars)<");
  });
});
