import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../lib/api", () => ({ readText: vi.fn() }));
vi.mock("../shell/actions", () => ({
  shell: { switchWorkspace: vi.fn(), switchProject: vi.fn(), projects: vi.fn(() => ({ list: [], active: "/r" })) },
}));
vi.mock("../shell/panes", () => ({ openPane: vi.fn() }));

const { openHit } = await import("./openHit");
const api = await import("../lib/api");
const { shell } = await import("../shell/actions");
const { openPane } = await import("../shell/panes");

const hit = (root: "project" | "notes", base = "/r") => ({ path: `${base}/x.png`, rel: "x.png", root, base });

describe("openHit", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(shell.projects).mockReturnValue({ list: [], active: "/r" });
  });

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

  it("switches to another open project before reading its file", async () => {
    const order: string[] = [];
    vi.mocked(shell.switchProject).mockImplementation(async () => {
      order.push("switch");
      vi.mocked(shell.projects).mockReturnValue({ list: [], active: "/q" });
    });
    vi.mocked(api.readText).mockImplementation(async () => (order.push("read"), "hi"));
    await openHit(hit("project", "/q"));
    expect(shell.switchProject).toHaveBeenCalledWith("/q");
    expect(order).toEqual(["switch", "read"]);
    expect(openPane).toHaveBeenCalledWith("code", { kind: "editor", path: "/q/x.png" });
  });

  it("does not switch for a file of the active project", async () => {
    vi.mocked(api.readText).mockResolvedValue("hi");
    await openHit(hit("project"));
    expect(shell.switchProject).not.toHaveBeenCalled();
  });

  it("stops with a clear message when the switch fails", async () => {
    await expect(openHit(hit("project", "/q"))).rejects.toThrow("cannot be opened");
    expect(api.readText).not.toHaveBeenCalled();
    expect(openPane).not.toHaveBeenCalled();
  });
});
