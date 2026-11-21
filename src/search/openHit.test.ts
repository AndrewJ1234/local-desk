import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../lib/api", () => ({ readText: vi.fn() }));
vi.mock("../shell/actions", () => ({ shell: { switchWorkspace: vi.fn() } }));
vi.mock("../shell/panes", () => ({ openPane: vi.fn() }));

const { openHit } = await import("./openHit");
const api = await import("../lib/api");
const { shell } = await import("../shell/actions");
const { openPane } = await import("../shell/panes");

const hit = (root: "project" | "notes") => ({ path: "/r/x.png", rel: "x.png", root, base: "/r" });

describe("openHit", () => {
  beforeEach(() => vi.clearAllMocks());

  for (const root of ["project", "notes"] as const) {
    it(`opens no tab when a ${root} file cannot be read`, async () => {
      vi.mocked(api.readText).mockRejectedValue("not a text file");
      await expect(openHit(hit(root))).rejects.toBe("not a text file");
      expect(openPane).not.toHaveBeenCalled();
      expect(shell.switchWorkspace).not.toHaveBeenCalled();
    });
  }

  it("opens a readable note in the notes workspace", async () => {
    vi.mocked(api.readText).mockResolvedValue("hi");
    await openHit(hit("notes"));
    expect(shell.switchWorkspace).toHaveBeenCalledWith("notes");
    expect(openPane).toHaveBeenCalledWith("notes", { kind: "editor", path: "/r/x.png" });
  });
});
