import { describe, expect, it, vi } from "vitest";
import { checkFromPalette, runCheck, runInstall, updateText, type UpdateState } from "./updates";

const info = { version: "0.2.0", notes: "Fixes" };

function track() {
  const seen: UpdateState[] = [];
  return { seen, set: (s: UpdateState) => void seen.push(s) };
}

describe("updates", () => {
  it("shows Installing… while installing", () => {
    expect(updateText({ kind: "installing" })).toBe("Installing…");
  });

  it("check shows available", async () => {
    const { seen, set } = track();
    await runCheck({ kind: "idle" }, set, { check: async () => info });
    expect(seen).toEqual([{ kind: "checking" }, { kind: "available", info }]);
    expect(updateText(seen[1])).toBe("Version 0.2.0 is available.");
  });

  it("check shows current", async () => {
    const { seen, set } = track();
    await runCheck({ kind: "idle" }, set, { check: async () => null });
    expect(seen[seen.length - 1]).toEqual({ kind: "current" });
    expect(updateText(seen[seen.length - 1])).toBe("You're up to date.");
  });

  it("check failure shows error", async () => {
    const { seen, set } = track();
    await runCheck({ kind: "idle" }, set, { check: async () => { throw new Error("x"); } });
    expect(seen[seen.length - 1]).toEqual({ kind: "error", message: "Couldn't check for updates." });
    expect(updateText(seen[seen.length - 1])).toBe("Couldn't check for updates.");
  });

  it("check is ignored while checking", async () => {
    const check = vi.fn(async () => null);
    const { seen, set } = track();
    await runCheck({ kind: "checking" }, set, { check });
    await runCheck({ kind: "installing" }, set, { check });
    expect(check).not.toHaveBeenCalled();
    expect(seen).toEqual([]);
  });

  it("install failure shows error, no restart", async () => {
    const { seen, set } = track();
    await runInstall(set, { install: async () => { throw new Error("x"); } });
    expect(seen).toEqual([{ kind: "installing" }, { kind: "error", message: "Couldn't install the update." }]);
  });

  it("palette asks before installing", async () => {
    const deps = { check: async () => info, install: vi.fn(async () => {}), ask: vi.fn(async () => false), message: vi.fn(async () => {}) };
    await checkFromPalette(deps);
    expect(deps.ask).toHaveBeenCalledWith("Version 0.2.0 is available.\n\nFixes", { okLabel: "Install and restart", cancelLabel: "Not now" });
    expect(deps.install).not.toHaveBeenCalled();
  });

  it("palette installs on yes", async () => {
    const deps = { check: async () => info, install: vi.fn(async () => {}), ask: vi.fn(async () => true), message: vi.fn(async () => {}) };
    await checkFromPalette(deps);
    expect(deps.install).toHaveBeenCalledOnce();
  });
});
