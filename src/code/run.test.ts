import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../lib/api", () => ({ termWrite: vi.fn() }));
vi.mock("../shell/panes", () => ({ openPane: vi.fn() }));

import { termWrite } from "../lib/api";
import type { Script } from "../lib/api";
import { openPane } from "../shell/panes";
import { clearPendingRun, commandFor, registerRunTab, runLast, runScript, unregisterRunTab } from "./run";

const s = (kind: Script["kind"], name: string, dir = ""): Script => ({ kind, name, dir });
const key = (root: string, cmd: string, dir = "") => `${root}\0${dir}\0${cmd}`;

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(openPane).mockReturnValue(true);
});

describe("commandFor", () => {
  it("builds one fixed template per kind", () => {
    expect(commandFor(s("pnpm", "dev"))).toBe("pnpm dev");
    expect(commandFor(s("yarn", "dev"))).toBe("yarn dev");
    expect(commandFor(s("npm", "dev"))).toBe("npm run dev");
    expect(commandFor(s("cargo", "run"))).toBe("cargo run");
    expect(commandFor(s("make", "build"))).toBe("make build");
    expect(commandFor(s("sh", "x.sh"))).toBe("./x.sh");
  });
  it("ignores dir: the tab opens in that folder instead", () => {
    expect(commandFor(s("cargo", "test", "src-tauri"))).toBe("cargo test");
  });
});

describe("runScript", () => {
  it("opens a named terminal in the root the first time", () => {
    runScript("/p", s("pnpm", "dev"));
    expect(openPane).toHaveBeenCalledWith("code", {
      kind: "terminal",
      cwd: "/p",
      run: "pnpm dev",
      title: "dev",
      runKey: key("/p", "pnpm dev"),
    });
  });
  it("titles cargo tabs with the word cargo", () => {
    runScript("/p", s("cargo", "run"));
    expect(vi.mocked(openPane).mock.calls[0][1]).toMatchObject({ title: "cargo run" });
  });
  it("restarts a live tab: Ctrl-C then the command, no new tab", () => {
    registerRunTab(key("/q", "pnpm dev"), 7);
    runScript("/q", s("pnpm", "dev"));
    expect(openPane).not.toHaveBeenCalled();
    expect(vi.mocked(termWrite).mock.calls).toEqual([[7, "\x03"], [7, "pnpm dev\r"]]);
    unregisterRunTab(key("/q", "pnpm dev"), 7);
  });
  it("keeps the same script in two roots apart", () => {
    registerRunTab(key("/a", "pnpm dev"), 1);
    runScript("/b", s("pnpm", "dev"));
    expect(openPane).toHaveBeenCalledTimes(1);
    expect(termWrite).not.toHaveBeenCalled();
    unregisterRunTab(key("/a", "pnpm dev"), 1);
  });
  it("opens a new tab once the key is unregistered", () => {
    registerRunTab(key("/c", "make x"), 3);
    unregisterRunTab(key("/c", "make x"), 3);
    runScript("/c", s("make", "x"));
    expect(openPane).toHaveBeenCalledTimes(1);
    expect(termWrite).not.toHaveBeenCalled();
  });
  it("ignores an unregister from a stale pty id", () => {
    registerRunTab(key("/d", "make x"), 5);
    unregisterRunTab(key("/d", "make x"), 4);
    runScript("/d", s("make", "x"));
    expect(termWrite).toHaveBeenCalledWith(5, "\x03");
    unregisterRunTab(key("/d", "make x"), 5);
  });
});

describe("dir scripts and double clicks", () => {
  it("opens in root/dir and restarts with the bare command", () => {
    const sc = s("cargo", "run", "src-tauri");
    runScript("/f", sc);
    expect(vi.mocked(openPane).mock.calls[0][1]).toMatchObject({
      cwd: "/f/src-tauri", run: "cargo run", runKey: key("/f", "cargo run", "src-tauri"),
    });
    registerRunTab(key("/f", "cargo run", "src-tauri"), 9);
    runScript("/f", sc);
    expect(vi.mocked(termWrite).mock.calls).toEqual([[9, "\x03"], [9, "cargo run\r"]]);
    unregisterRunTab(key("/f", "cargo run", "src-tauri"), 9);
  });
  it("keeps cargo run at the root and in src-tauri apart", () => {
    runScript("/g", s("cargo", "run"));
    runScript("/g", s("cargo", "run", "src-tauri"));
    expect(openPane).toHaveBeenCalledTimes(2);
    clearPendingRun(key("/g", "cargo run"));
    clearPendingRun(key("/g", "cargo run", "src-tauri"));
  });
  it("opens one tab for two quick clicks, and again after the pending key clears", () => {
    runScript("/h", s("pnpm", "dev"));
    runScript("/h", s("pnpm", "dev"));
    expect(openPane).toHaveBeenCalledTimes(1);
    clearPendingRun(key("/h", "pnpm dev"));
    runScript("/h", s("pnpm", "dev"));
    expect(openPane).toHaveBeenCalledTimes(2);
    clearPendingRun(key("/h", "pnpm dev"));
  });
  it("registering a tab clears pending", () => {
    runScript("/i", s("pnpm", "dev"));
    registerRunTab(key("/i", "pnpm dev"), 2);
    unregisterRunTab(key("/i", "pnpm dev"), 2);
    runScript("/i", s("pnpm", "dev"));
    expect(openPane).toHaveBeenCalledTimes(2);
    clearPendingRun(key("/i", "pnpm dev"));
  });
});

describe("no Code dock", () => {
  it("does not leave the key pending when nothing opened", () => {
    vi.mocked(openPane).mockReturnValueOnce(false);
    runScript("/j", s("pnpm", "dev"));
    runScript("/j", s("pnpm", "dev"));
    expect(openPane).toHaveBeenCalledTimes(2);
    clearPendingRun(key("/j", "pnpm dev"));
  });
});

describe("runLast", () => {
  it("repeats the last run", () => {
    runScript("/e", s("npm", "t"));
    clearPendingRun(key("/e", "npm run t"));
    vi.mocked(openPane).mockClear();
    runLast();
    expect(openPane).toHaveBeenCalledTimes(1);
    expect(vi.mocked(openPane).mock.calls[0][1]).toMatchObject({ cwd: "/e", run: "npm run t" });
  });
});

describe("restored tabs", () => {
  it("spawnedTerminalParams drops runKey so a restored tab never claims a live run", async () => {
    const { spawnedTerminalParams } = await vi.importActual<typeof import("../shell/panes")>("../shell/panes");
    const p = spawnedTerminalParams({ kind: "terminal", runKey: "k" }, "/p");
    expect(Object.keys(p)).toContain("runKey");
    expect(p.runKey).toBeUndefined();
  });
});
