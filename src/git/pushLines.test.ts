import { describe, expect, it } from "vitest";
import { pushLines } from "./pushLines";

const base = { branch: "main" as string | null, upstream: "origin/main", ahead: 0, behind: 0, on_branch: 3 };

describe("pushLines", () => {
  it("says up to date only when ahead and behind are 0", () => {
    expect(pushLines(base)).toEqual(["Up to date", "→ origin/main"]);
  });
  it("shows ahead only", () => {
    expect(pushLines({ ...base, ahead: 2 })).toEqual(["↑ 2 to push", "→ origin/main"]);
  });
  it("shows behind only without Up to date", () => {
    expect(pushLines({ ...base, behind: 4 })).toEqual(["→ origin/main", "↓ 4 behind"]);
  });
  it("says detached instead of counting commits", () => {
    expect(pushLines({ ...base, branch: null, upstream: null })).toEqual(["Detached · not on a branch"]);
  });
  it("pluralises commits when there is no upstream", () => {
    expect(pushLines({ ...base, upstream: null, on_branch: 1 })).toEqual(["Not on GitHub yet · 1 commit on this branch"]);
    expect(pushLines({ ...base, upstream: null, on_branch: 5 })).toEqual(["Not on GitHub yet · 5 commits on this branch"]);
  });
});
