import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../lib/api", () => ({
  aboutMeOpen: vi.fn(async () => "/data/notes/About me.md"),
  errorText: (e: unknown) => String(e),
  getSettings: vi.fn(),
  setCaptureShortcut: vi.fn(),
  createNote: vi.fn(),
  setProjectDir: vi.fn(),
}));
vi.mock("../shell/panes", () => ({ openPane: vi.fn() }));
vi.mock("../shell/actions", () => ({ shell: { switchWorkspace: vi.fn() }, openProjectFolder: vi.fn() }));
vi.mock("../theme/theme", () => ({ setTheme: vi.fn() }));
vi.mock("../lib/events", () => ({ emit: vi.fn() }));

const { openAboutMe } = await import("./open");
const { COMMANDS } = await import("../palette/commands");
const api = await import("../lib/api");
const panes = await import("../shell/panes");
const actions = await import("../shell/actions");

describe("About me", () => {
  beforeEach(() => vi.clearAllMocks());

  it("is in the palette", () => {
    const c = COMMANDS.find((x) => x.id === "about-me-open");
    expect(c?.label).toBe("About me: Open");
    expect(c?.run).toBe(openAboutMe);
  });

  it("opens the returned path in the notes editor", async () => {
    await openAboutMe();
    expect(actions.shell.switchWorkspace).toHaveBeenCalledWith("notes");
    expect(panes.openPane).toHaveBeenCalledWith("notes", { kind: "editor", path: "/data/notes/About me.md" });
  });

  it("alerts the error text on failure", async () => {
    const alert = vi.fn();
    vi.stubGlobal("window", { alert });
    vi.mocked(api.aboutMeOpen).mockRejectedValueOnce("boom");
    await openAboutMe();
    expect(alert).toHaveBeenCalledWith("boom");
    expect(panes.openPane).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});
