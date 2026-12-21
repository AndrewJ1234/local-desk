import { describe, expect, it, vi } from "vitest";

vi.mock("../lib/api", () => ({
  getSettings: vi.fn(async () => ({
    project_dir: null,
    capture_shortcut: "Alt+Space",
    launch_at_login: false,
  })),
  setCaptureShortcut: vi.fn(async () => {}),
  createNote: vi.fn(async (name: string) => `/notes/${name}.md`),
  setProjectDir: vi.fn(),
}));

vi.mock("../theme/theme", () => ({ setTheme: vi.fn() }));

vi.mock("../lib/events", () => ({ emit: vi.fn() }));

const { COMMANDS } = await import("./commands");
const api = await import("../lib/api");
const events = await import("../lib/events");
const theme = await import("../theme/theme");
const byId = (id: string) => COMMANDS.find((c) => c.id === id)!;

describe("palette text-input commands", () => {
  it("pre-fills the capture shortcut with the current setting", async () => {
    expect(await byId("capture-shortcut").input!.initial!()).toBe("Alt+Space");
  });

  it("submits the shortcut and the note name", async () => {
    await byId("capture-shortcut").input!.submit("Cmd+J");
    expect(api.setCaptureShortcut).toHaveBeenCalledWith("Cmd+J");
    await byId("new-note").input!.submit("idea");
    expect(api.createNote).toHaveBeenCalledWith("idea");
  });

  it("announces settings-changed after a successful capture shortcut submit", async () => {
    await byId("capture-shortcut").input!.submit("Cmd+J");
    expect(events.emit).toHaveBeenCalledWith("settings-changed");
  });

});

describe("notes home and table commands", () => {
  it("are labelled Notes: Home and Notes: Table", () => {
    expect(byId("notes-home").label).toBe("Notes: Home");
    expect(byId("notes-table").label).toBe("Notes: Table");
  });
});

describe("theme commands", () => {
  it("has one per theme", () => {
    expect(COMMANDS.filter((c) => c.id.startsWith("theme-"))).toHaveLength(18);
  });

  it("labels and runs a theme", () => {
    const c = byId("theme-tokyo-night");
    expect(c.label).toBe("Theme: Tokyo Night");
    c.run!();
    expect(theme.setTheme).toHaveBeenCalledWith("tokyo-night");
  });
});
