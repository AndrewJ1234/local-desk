import { describe, expect, it } from "vitest";
import { formatLspHint, formatProblems, installHint, languageName } from "./editorStatus";

describe("formatProblems", () => {
  it("shows errors then warnings", () => {
    expect(formatProblems(2, 5)).toBe("⊗ 2  ⚠ 5");
    expect(formatProblems(0, 0)).toBe("⊗ 0  ⚠ 0");
  });
});

describe("languageName", () => {
  it("names the language, JavaScript for js-family files", () => {
    expect(languageName("rust", "/p/a.rs")).toBe("Rust");
    expect(languageName("python", "/p/a.py")).toBe("Python");
    expect(languageName("typescript", "/p/a.ts")).toBe("TypeScript");
    expect(languageName("typescript", "/p/a.tsx")).toBe("TypeScript");
    for (const f of ["a.js", "a.jsx", "a.mjs", "a.cjs"]) expect(languageName("typescript", `/p/${f}`)).toBe("JavaScript");
  });
});

describe("formatLspHint", () => {
  it("says what is wrong, nothing when fine", () => {
    expect(formatLspHint("Rust", "missing")).toBe("Rust: no language server");
    expect(formatLspHint("Rust", "starting")).toBe("Rust: starting…");
    expect(formatLspHint("Rust", "stopped")).toBe("Rust: stopped");
    expect(formatLspHint("Rust", "ready")).toBeNull();
    expect(formatLspHint("Rust", undefined)).toBeNull();
  });
});

it("installHint names the install command", () => {
  expect(installHint("rust")).toBe("rustup component add rust-analyzer");
  expect(installHint("typescript")).toBe("npm i -g typescript-language-server typescript");
  expect(installHint("python")).toBe("npm i -g pyright");
});
