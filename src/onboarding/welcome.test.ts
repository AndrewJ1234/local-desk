import { beforeEach, describe, expect, it, vi } from "vitest";
import * as api from "../lib/api";
import { openWelcome, welcomeText } from "./welcome";

vi.mock("../lib/api");

describe("welcome note", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(api.getSettings).mockResolvedValue({ dictation_shortcut: "Alt+Space" } as Awaited<ReturnType<typeof api.getSettings>>);
  });

  it("lists the key shortcuts from actions.json", () => {
    const t = welcomeText("⌥Space");
    for (const k of ["⌘K", "⌘P", "⌘1", "⌘6", "⌘B", "⌘,", "⌃`", "⌥Space"]) expect(t).toContain(k);
    expect(t).toContain("~/big-app-data");
  });

  it("writes the note when it is missing", async () => {
    vi.mocked(api.createNote).mockResolvedValue("/n/Welcome.md");
    expect(await openWelcome()).toBe("/n/Welcome.md");
    expect(api.createNote).toHaveBeenCalledWith("Welcome");
    expect(api.writeText).toHaveBeenCalledWith("/n/Welcome.md", expect.stringContaining("# Welcome"));
  });

  it("opens an existing Welcome.md without overwriting it", async () => {
    vi.mocked(api.createNote).mockRejectedValue("A note with this name already exists.");
    vi.mocked(api.listNotes).mockResolvedValue([{ path: "/n/Welcome.md", rel: "Welcome.md", modified_ms: 0 }] as Awaited<ReturnType<typeof api.listNotes>>);
    vi.mocked(api.readText).mockResolvedValue("my notes");
    expect(await openWelcome()).toBe("/n/Welcome.md");
    expect(api.writeText).not.toHaveBeenCalled();
  });

  it("fills an existing empty Welcome.md", async () => {
    vi.mocked(api.createNote).mockRejectedValue("A note with this name already exists.");
    vi.mocked(api.listNotes).mockResolvedValue([{ path: "/n/Welcome.md", rel: "Welcome.md", modified_ms: 0 }] as Awaited<ReturnType<typeof api.listNotes>>);
    vi.mocked(api.readText).mockResolvedValue("  \n");
    expect(await openWelcome()).toBe("/n/Welcome.md");
    expect(api.writeText).toHaveBeenCalledWith("/n/Welcome.md", expect.stringContaining("# Welcome"));
  });

  it("creates nothing when settings fail", async () => {
    vi.mocked(api.getSettings).mockRejectedValue("settings broke");
    await expect(openWelcome()).rejects.toBe("settings broke");
    expect(api.createNote).not.toHaveBeenCalled();
  });

  it("passes other errors through", async () => {
    vi.mocked(api.createNote).mockRejectedValue("Path is outside the allowed folders");
    await expect(openWelcome()).rejects.toBe("Path is outside the allowed folders");
  });
});
