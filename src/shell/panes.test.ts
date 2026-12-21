import { describe, expect, it, vi } from "vitest";
import { addTerminal, closeEditors, confirmClose, cycleTab, terminalTitle, spawnedTerminalParams, toggleBottomTerminal, isPanelDirty, openTabs, openPane, showTab, registerExtraApi, registerWorkspaceApi, setPanelDirty, unregisterExtraApi, unregisterWorkspaceApi, workspaceApi, workspaceOf, type PaneParams } from "./panes";
import type { DockviewApi, DockviewGroupPanel } from "dockview-react";

describe("closing editor tabs", () => {
  it("closes a clean tab without asking", async () => {
    const ask = vi.fn(async () => false);
    expect(await confirmClose(false, ask)).toBe(true);
    expect(ask).not.toHaveBeenCalled();
  });

  it("asks before closing a dirty tab and respects the answer", async () => {
    expect(await confirmClose(true, async () => false)).toBe(false);
    expect(await confirmClose(true, async () => true)).toBe(true);
  });

  it("tracks dirty panels by id", () => {
    setPanelDirty("editor-1", true);
    expect(isPanelDirty("editor-1")).toBe(true);
    setPanelDirty("editor-1", false);
    expect(isPanelDirty("editor-1")).toBe(false);
  });
});

describe("workspaceOf", () => {
  const fakeApi = (ids: string[]) =>
    ({ getPanel: (id: string) => (ids.includes(id) ? {} : undefined) }) as unknown as DockviewApi;

  it("finds the workspace that holds a panel", () => {
    registerWorkspaceApi("code", fakeApi(["editor-1"]));
    registerWorkspaceApi("notes", fakeApi(["editor-2"]));
    expect(workspaceOf("editor-2")).toBe("notes");
    expect(workspaceOf("editor-1")).toBe("code");
    expect(workspaceOf("nope")).toBeUndefined();
  });
});

describe("openPane", () => {
  it("opens a thought map with its title", () => {
    const added: Array<{ title: string; component: string }> = [];
    registerWorkspaceApi("notes", {
      panels: [],
      addPanel: (o: { title: string; component: string }) => void added.push(o),
    } as unknown as DockviewApi);
    openPane("notes", { kind: "graph", focus: "/n/a.md" });
    expect(added).toEqual([expect.objectContaining({ component: "graph", title: "Thought map" })]);
  });

  it("opens a subject timeline titled with its subject", () => {
    const added: Array<{ title: string; component: string }> = [];
    registerWorkspaceApi("code", {
      panels: [],
      addPanel: (o: { title: string; component: string }) => void added.push(o),
    } as unknown as DockviewApi);
    openPane("code", { kind: "timeline", subject: "#energy" });
    expect(added).toEqual([expect.objectContaining({ component: "timeline", title: "#energy" })]);
  });

  it("opens beside the active pane when given a position", () => {
    const added: Array<{ position?: unknown }> = [];
    registerWorkspaceApi("notes", {
      panels: [],
      addPanel: (o: { position?: unknown }) => void added.push(o),
    } as unknown as DockviewApi);
    openPane("notes", { kind: "terminal" }, "right");
    openPane("notes", { kind: "terminal" });
    expect(added[0].position).toEqual({ direction: "right" });
    expect(added[1].position).toBeUndefined();
  });
});

describe("openPane settings", () => {
  it("opens settings titled Settings", () => {
    const added: Array<{ title: string; component: string }> = [];
    registerWorkspaceApi("notes", { panels: [], addPanel: (o: { title: string; component: string }) => void added.push(o) } as unknown as DockviewApi);
    openPane("notes", { kind: "settings" });
    expect(added).toEqual([expect.objectContaining({ component: "settings", title: "Settings" })]);
  });

  it("focuses the open settings tab instead of adding another", () => {
    const setActive = vi.fn();
    const addPanel = vi.fn();
    registerWorkspaceApi("code", { panels: [{ params: { kind: "settings" }, api: { setActive } }], addPanel } as unknown as DockviewApi);
    openPane("code", { kind: "settings" });
    expect(setActive).toHaveBeenCalledOnce();
    expect(addPanel).not.toHaveBeenCalled();
  });
});

describe("openPane table", () => {
  it("opens table titled Table", () => {
    const added: Array<{ title: string; component: string }> = [];
    registerWorkspaceApi("notes", { panels: [], addPanel: (o: { title: string; component: string }) => void added.push(o) } as unknown as DockviewApi);
    openPane("notes", { kind: "table" });
    expect(added).toEqual([expect.objectContaining({ component: "table", title: "Table" })]);
  });

  it("opens home titled Notes, once", () => {
    const added: Array<{ title: string; component: string }> = [];
    const setActive = vi.fn();
    registerWorkspaceApi("notes", { panels: [], addPanel: (o: { title: string; component: string }) => void added.push(o) } as unknown as DockviewApi);
    openPane("notes", { kind: "home" });
    expect(added).toEqual([expect.objectContaining({ component: "home", title: "Notes" })]);
    registerWorkspaceApi("notes", { panels: [{ params: { kind: "home" }, api: { setActive } }], addPanel: vi.fn() } as unknown as DockviewApi);
    openPane("notes", { kind: "home" });
    expect(setActive).toHaveBeenCalledOnce();
  });

  it("focuses the open table tab instead of adding another", () => {
    const setActive = vi.fn();
    const addPanel = vi.fn();
    registerWorkspaceApi("notes", { panels: [{ params: { kind: "table" }, api: { setActive } }], addPanel } as unknown as DockviewApi);
    openPane("notes", { kind: "table" });
    expect(setActive).toHaveBeenCalledOnce();
    expect(addPanel).not.toHaveBeenCalled();
  });
});

describe("openPane from an empty New tab", () => {
  type Added = { id: string; component: string; position?: unknown };
  const fake = (active: { id: string; params: PaneParams } | undefined, others: { params: PaneParams }[] = []) => {
    const added: Added[] = [];
    const closed: string[] = [];
    const activePanel = active && { ...active, api: { close: () => closed.push(active.id) } };
    const api = {
      activePanel,
      panels: [...(activePanel ? [activePanel] : []), ...others.map((o, i) => ({ id: `o${i}`, params: o.params, api: { setActive: () => closed.push("activated") } }))],
      addPanel: (o: Added) => void added.push(o),
    } as unknown as DockviewApi;
    return { api, added, closed };
  };

  it("opens a note in the empty tab's place and closes the empty tab", () => {
    const f = fake({ id: "blank", params: { kind: "newtab" } });
    registerWorkspaceApi("notes", f.api);
    openPane("notes", { kind: "editor", path: "/n/a.md" });
    expect(f.added[0]).toEqual(expect.objectContaining({ component: "editor", position: { referencePanel: "blank" } }));
    expect(f.closed).toEqual(["blank"]);
  });

  it("closes the empty tab when the note is already open elsewhere", () => {
    const f = fake({ id: "blank", params: { kind: "newtab" } }, [{ params: { kind: "editor", path: "/n/a.md" } }]);
    registerWorkspaceApi("notes", f.api);
    openPane("notes", { kind: "editor", path: "/n/a.md" });
    expect(f.added).toEqual([]);
    expect(f.closed).toEqual(["activated", "blank"]);
  });

  it("keeps other tabs, and keeps the empty tab for non-notes or a split", () => {
    const f = fake({ id: "ed", params: { kind: "editor", path: "/n/b.md" } });
    registerWorkspaceApi("notes", f.api);
    openPane("notes", { kind: "editor", path: "/n/a.md" });
    expect(f.added[0].position).toBeUndefined();

    const g = fake({ id: "blank", params: { kind: "newtab" } });
    registerWorkspaceApi("notes", g.api);
    openPane("notes", { kind: "graph" });
    openPane("notes", { kind: "editor", path: "/n/a.md" }, "right");
    expect(g.added.map((a) => a.position)).toEqual([undefined, { direction: "right" }]);
    expect(g.closed).toEqual([]);
  });

  it("titles the empty tab New tab", () => {
    const f = fake(undefined);
    registerWorkspaceApi("notes", f.api);
    openPane("notes", { kind: "newtab" });
    expect(f.added[0]).toEqual(expect.objectContaining({ component: "newtab", title: "New tab" }));
  });
});

describe("closeEditors", () => {
  it("closes every editor of the path in every workspace, and nothing else", () => {
    const closed: string[] = [];
    const panel = (id: string, params: PaneParams) => ({ id, params, api: { close: () => closed.push(id) } });
    const fake = (panels: ReturnType<typeof panel>[]) => ({ panels }) as unknown as DockviewApi;
    registerWorkspaceApi("notes", fake([
      panel("a", { kind: "editor", path: "/n/x.md" }),
      panel("b", { kind: "editor", path: "/n/y.md" }),
      panel("c", { kind: "timeline", subject: "/n/x.md" }),
    ]));
    registerWorkspaceApi("code", fake([panel("d", { kind: "editor", path: "/n/x.md" })]));
    closeEditors("/n/x.md");
    expect(closed.sort()).toEqual(["a", "d"]);
  });

  it("also closes editors in docks registered as extra (other code projects)", () => {
    const closed: string[] = [];
    const panel = (id: string, params: PaneParams) => ({ id, params, api: { close: () => closed.push(id) } });
    const fake = (panels: ReturnType<typeof panel>[]) => ({ panels, getPanel: (id: string) => panels.find((p) => p.id === id) }) as unknown as DockviewApi;
    registerWorkspaceApi("notes", fake([]));
    registerWorkspaceApi("code", fake([]));
    registerExtraApi("code", "/b", fake([panel("e", { kind: "editor", path: "/n/x.md" })]));
    closeEditors("/n/x.md");
    expect(closed).toContain("e");
    expect(workspaceOf("e")).toBe("code");
    unregisterExtraApi("code", "/b");
    expect(workspaceOf("e")).toBeUndefined();
  });

  it("workspaceApi is undefined after unregisterWorkspaceApi", () => {
    registerWorkspaceApi("code", {} as unknown as DockviewApi);
    unregisterWorkspaceApi("code");
    expect(workspaceApi("code")).toBeUndefined();
  });
});

describe("terminalTitle", () => {
  it("custom name wins; empty or missing falls back to the folder name", () => {
    expect(terminalTitle("server", "/a/b")).toBe("server");
    expect(terminalTitle(" server ", "/a/b")).toBe("server");
    expect(terminalTitle("", "/a/b")).toBe("b");
    expect(terminalTitle("  ", "/a/b")).toBe("b");
    expect(terminalTitle(undefined, "/a/b")).toBe("b");
  });
});

describe("openPane in Code sorts file tabs", () => {
  const fake = (existing: Array<{ params: PaneParams }>) => {
    const moves: unknown[] = [];
    const group: { panels: unknown[] } = { panels: [] };
    const api = {
      panels: [],
      addPanel: (o: { params: PaneParams }) => {
        const p = { params: o.params, group, api: { moveTo: (m: unknown) => void moves.push(m) } };
        group.panels = [...existing, p];
        return p;
      },
    } as unknown as DockviewApi;
    return { api, moves, group };
  };

  it("puts a new code file tab at its sorted place, before terminals", () => {
    const f = fake([
      { params: { kind: "editor", path: "/p/a.ts" } },
      { params: { kind: "editor", path: "/p/c.ts" } },
      { params: { kind: "terminal" } },
    ]);
    registerWorkspaceApi("code", f.api);
    openPane("code", { kind: "editor", path: "/p/b.ts" });
    expect(f.moves).toEqual([{ group: f.group, index: 1 }]);
  });

  it("does not move a tab that is already in place, nor Notes tabs", () => {
    const f = fake([{ params: { kind: "editor", path: "/p/a.ts" } }]);
    registerWorkspaceApi("code", f.api);
    openPane("code", { kind: "editor", path: "/p/b.ts" });
    registerWorkspaceApi("notes", f.api);
    openPane("notes", { kind: "editor", path: "/p/0.md" });
    expect(f.moves).toEqual([]);
  });
});

describe("toggleBottomTerminal (⌃`)", () => {
  type P = { id: string; params: PaneParams; group: object; api: { setActive: () => void } };
  const make = (opts: { maximized?: boolean; activeId?: string; withBelow?: boolean } = {}) => {
    const log: unknown[] = [];
    const files = { id: "g1" };
    const bottom = { id: "g2" };
    const panel = (id: string, params: PaneParams, group: object): P => ({ id, params, group, api: { setActive: () => void log.push(["active", id]) } });
    const panels: P[] = [panel("f", { kind: "editor", path: "/p/a.ts" }, files)];
    if (opts.withBelow) panels.push(panel("t", { kind: "terminal", below: true }, bottom));
    const api = {
      panels,
      groups: [files, ...(opts.withBelow ? [bottom] : [])],
      activePanel: panels.find((p) => p.id === (opts.activeId ?? "f")),
      height: 600,
      addPanel: (o: unknown) => void log.push(["add", o]),
      hasMaximizedGroup: () => !!opts.maximized,
      exitMaximizedGroup: () => void log.push(["exit"]),
      maximizeGroup: (p: P) => void log.push(["max", p.id]),
    } as unknown as DockviewApi;
    return { api, log };
  };

  it("opens a terminal below the file when there is none", () => {
    const f = make();
    toggleBottomTerminal(f.api);
    expect(f.log).toEqual([
      ["add", expect.objectContaining({ component: "terminal", params: { kind: "terminal", below: true }, position: { referencePanel: "f", direction: "below" }, initialHeight: 200 })],
    ]);
  });

  it("hides the focused terminal: the file's group takes the space", () => {
    const f = make({ withBelow: true, activeId: "t" });
    toggleBottomTerminal(f.api);
    expect(f.log).toEqual([["max", "f"], ["active", "f"]]);
  });

  it("shows a hidden terminal again", () => {
    const f = make({ withBelow: true, maximized: true });
    toggleBottomTerminal(f.api);
    expect(f.log).toEqual([["exit"], ["active", "t"]]);
  });

  it("moves focus to the terminal when the file has focus; reuses a restored one", () => {
    const f = make({ withBelow: true });
    toggleBottomTerminal(f.api);
    expect(f.log).toEqual([["active", "t"]]);
  });
});

describe("openPane from the ⌃` terminal", () => {
  it("opens the file in the file group above, not among the terminals", () => {
    const files = { panels: [] as unknown[] };
    const bottom = { panels: [] as unknown[] };
    const term = { id: "t", params: { kind: "terminal", below: true }, group: bottom };
    const added: Array<{ position?: unknown }> = [];
    registerWorkspaceApi("code", {
      activePanel: term,
      panels: [{ id: "f", params: { kind: "editor", path: "/p/a.ts" }, group: files }, term],
      addPanel: (o: { position?: unknown }) => void added.push(o),
    } as unknown as DockviewApi);
    openPane("code", { kind: "editor", path: "/p/b.ts" });
    expect(added[0].position).toEqual({ referenceGroup: files });
  });
});

describe("cycleTab (⌘⇧] / ⌘⇧[)", () => {
  const make = (activeId: string | null) => {
    const log: string[] = [];
    const panels = ["a", "b", "c"].map((id) => ({ id, api: { setActive: () => void log.push(id) } }));
    const group = { panels, activePanel: panels.find((p) => p.id === activeId) };
    const api = { activeGroup: activeId === null ? undefined : group } as unknown as DockviewApi;
    return { api, log };
  };

  it("moves to the next tab in the focused group and wraps", () => {
    const f = make("b");
    cycleTab(f.api, 1);
    expect(f.log).toEqual(["c"]);
    const g = make("c");
    cycleTab(g.api, 1);
    expect(g.log).toEqual(["a"]);
  });

  it("moves to the previous tab and wraps", () => {
    const f = make("a");
    cycleTab(f.api, -1);
    expect(f.log).toEqual(["c"]);
  });

  it("does nothing without a focused group", () => {
    const f = make(null);
    cycleTab(f.api, 1);
    expect(f.log).toEqual([]);
  });
});

describe("spawnedTerminalParams", () => {
  it("drops the first command once the terminal has started", () => {
    const p = spawnedTerminalParams({ kind: "terminal", run: "echo hi", title: "x" }, "/repo");
    expect(p).toEqual({ kind: "terminal", title: "x", cwd: "/repo", run: undefined });
    // The key must be present as undefined: that is what makes dockview delete the old value.
    expect(Object.keys(p)).toContain("run");
  });
});

describe("addTerminal (terminal header buttons)", () => {
  const run = (active: PaneParams | undefined, opts?: { run?: string; right?: boolean }) => {
    const added: Array<{ params: PaneParams; position: { referenceGroup: unknown; direction?: string } }> = [];
    const group = { activePanel: active && { params: active } } as unknown as DockviewGroupPanel;
    addTerminal({ addPanel: ((o: (typeof added)[number]) => void added.push(o)) as never }, group, opts);
    return { added: added[0], group };
  };

  it("opens in the same group, in the active terminal's folder", () => {
    const { added, group } = run({ kind: "terminal", cwd: "/p/app" });
    expect(added.params).toEqual({ kind: "terminal", cwd: "/p/app" });
    expect(added.position).toEqual({ referenceGroup: group });
  });

  it("splits to the right and types `run` once", () => {
    const { added } = run({ kind: "terminal", cwd: "/p" }, { run: "claude", right: true });
    expect(added.params).toEqual({ kind: "terminal", cwd: "/p", run: "claude" });
    expect(added.position.direction).toBe("right");
  });

  it("ignores a non-terminal active pane's folder", () => {
    expect(run({ kind: "editor", path: "/p/a.ts" }).added.params).toEqual({ kind: "terminal" });
  });
});

describe("openTabs", () => {
  const dock = (panels: Array<{ id: string; title?: string; params: PaneParams }>) =>
    ({ panels, getPanel: (id: string) => panels.find((p) => p.id === id) }) as unknown as DockviewApi;

  it("lists editors once per dock and terminals, from every code project and Notes", () => {
    registerWorkspaceApi("notes", dock([{ id: "n1", params: { kind: "editor", path: "/n/n.md" } }, { id: "g", params: { kind: "graph" } }]));
    registerExtraApi("code", "/a", dock([
      { id: "a1", params: { kind: "editor", path: "/a/x.ts" } },
      { id: "a2", title: "dev", params: { kind: "terminal" } },
      { id: "a3", params: { kind: "editor", path: "/a/x.ts" } },
    ]));
    registerExtraApi("code", "/b", dock([{ id: "b1", title: "b", params: { kind: "terminal" } }]));
    expect(openTabs()).toEqual([
      { ws: "code", project: "/a", id: "a1", title: "x.ts", path: "/a/x.ts" },
      { ws: "code", project: "/a", id: "a2", title: "dev" },
      { ws: "code", project: "/b", id: "b1", title: "b" },
      { ws: "notes", id: "n1", title: "n.md", path: "/n/n.md" },
    ]);
    unregisterExtraApi("code", "/a");
    unregisterExtraApi("code", "/b");
  });

  it("showTab activates the panel in its project's dock", () => {
    const setActive = vi.fn();
    const panels = [{ id: "t", params: { kind: "terminal" }, api: { setActive } }];
    registerExtraApi("code", "/c", { panels, getPanel: (id: string) => panels.find((p) => p.id === id) } as unknown as DockviewApi);
    showTab({ ws: "code", project: "/c", id: "t", title: "c" });
    expect(setActive).toHaveBeenCalled();
    unregisterExtraApi("code", "/c");
  });
});
