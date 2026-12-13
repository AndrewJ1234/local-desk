import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../lib/api", () => ({ getSettings: vi.fn(async () => ({ ai_command: "claude" })) }));
vi.mock("../code/run", () => ({ runLast: vi.fn() }));
vi.mock("./panes", () => ({ openPane: vi.fn(), workspaceApi: vi.fn(), cycleTab: vi.fn() }));
vi.mock("../lib/events", () => ({ emit: vi.fn() }));

import { emit } from "../lib/events";
import { WORKSPACES, type WorkspaceId } from "../workspaces";
import { APP_ACTIONS } from "./appActions";
import { appActionHandlers, type ShellCtx } from "./appActionHandlers";
import { openPane } from "./panes";
import { runLast } from "../code/run";

function setup(active: WorkspaceId) {
  const ctx = {
    activeWorkspace: vi.fn(() => active),
    switchTo: vi.fn(),
    toggleSidebar: vi.fn(),
    openPalette: vi.fn(),
    openFilePalette: vi.fn(),
    searchNotes: vi.fn(),
    searchCode: vi.fn(),
    toggleTerminal: vi.fn(),
    showPanel: vi.fn(),
    closeActive: vi.fn(),
  } satisfies ShellCtx;
  return { ctx, h: appActionHandlers(ctx) };
}

beforeEach(() => vi.clearAllMocks());

describe("appActionHandlers", () => {
  it("has a handler for every action without same_as", () => {
    const ids = APP_ACTIONS.filter((a) => !a.same_as).map((a) => a.id).sort();
    expect(Object.keys(setup("code").h).sort()).toEqual(ids);
  });
  it("new-file asks for a name in Code only", () => {
    setup("code").h["new-file"]();
    expect(emit).toHaveBeenCalledWith("new-file");
    vi.mocked(emit).mockClear();
    setup("notes").h["new-file"]();
    expect(emit).not.toHaveBeenCalled();
  });
  it("run-last shows Code, then repeats the last script", () => {
    const { ctx, h } = setup("notes");
    h["run-last"]();
    expect(ctx.switchTo).toHaveBeenCalledWith("code");
    expect(runLast).toHaveBeenCalled();
  });
  it("ws-3 switches to the third workspace", () => {
    const { ctx, h } = setup("today");
    h["ws-3"]();
    expect(ctx.switchTo).toHaveBeenCalledWith(WORKSPACES[2].id);
  });
  it("search-notes follows the active workspace", () => {
    const a = setup("code");
    a.h["search-notes"]();
    expect(a.ctx.searchCode).toHaveBeenCalled();
    const b = setup("notes");
    b.h["search-notes"]();
    expect(b.ctx.searchNotes).toHaveBeenCalled();
  });
  it("show-files / show-git pick the workspace", () => {
    const a = setup("notes");
    a.h["show-files"]();
    expect(a.ctx.switchTo).toHaveBeenCalledWith("notes");
    expect(a.ctx.showPanel).toHaveBeenCalledWith("notes", "files");
    const b = setup("notes");
    b.h["show-git"]();
    expect(b.ctx.showPanel).toHaveBeenCalledWith("code", "git");
  });
  it("close-tab depends on the workspace", () => {
    const a = setup("code");
    a.h["close-tab"]();
    expect(a.ctx.closeActive).toHaveBeenCalled();
    const b = setup("browser");
    b.h["close-tab"]();
    expect(emit).toHaveBeenCalledWith("browser-close-tab");
    vi.clearAllMocks();
    const c = setup("today");
    c.h["close-tab"]();
    expect(emit).not.toHaveBeenCalled();
    expect(c.ctx.closeActive).not.toHaveBeenCalled();
  });
  it("palette opens the palette", () => {
    const { ctx, h } = setup("code");
    h.palette();
    expect(ctx.openPalette).toHaveBeenCalled();
  });
  it("settings opens in Code when Code is active", () => {
    const { ctx, h } = setup("code");
    h["settings"]();
    expect(ctx.switchTo).toHaveBeenCalledWith("code");
    expect(openPane).toHaveBeenCalledWith("code", { kind: "settings" });
  });
  it("settings opens in Notes from Today or Browser", () => {
    for (const ws of ["today", "browser"] as const) {
      vi.clearAllMocks();
      const { ctx, h } = setup(ws);
      h["settings"]();
      expect(ctx.switchTo).toHaveBeenCalledWith("notes");
      expect(openPane).toHaveBeenCalledWith("notes", { kind: "settings" });
    }
  });
});
