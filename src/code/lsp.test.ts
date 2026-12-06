import { beforeEach, describe, expect, it, vi } from "vitest";

const handlers: Record<string, (e: { payload: unknown }) => void> = {};
vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn((name: string, h: (e: { payload: unknown }) => void) => {
    handlers[name] = h;
    return Promise.resolve(() => {});
  }),
}));
vi.mock("../lib/api", () => ({ lspStart: vi.fn(), lspSend: vi.fn(() => Promise.resolve()), lspStop: vi.fn(() => Promise.resolve()) }));
vi.mock("@codemirror/lsp-client", () => ({
  serverDiagnostics: () => ({}),
  LSPClient: class {
    initializing = Promise.resolve(null);
    connect() {
      return this;
    }
    disconnect() {}
    plugin() {
      return [];
    }
  },
}));

import * as api from "../lib/api";
import { claimFile, clientFor, fileUri, lspState, lspTarget, releaseFile, stopProject } from "./lsp";

const start = vi.mocked(api.lspStart);
beforeEach(() => vi.clearAllMocks());

describe("lspTarget", () => {
  it("maps extensions to server language and languageId", () => {
    expect(lspTarget("/p/a.rs")).toEqual({ language: "rust", languageId: "rust" });
    expect(lspTarget("/p/a.tsx")).toEqual({ language: "typescript", languageId: "typescriptreact" });
    expect(lspTarget("/p/a.mjs")).toEqual({ language: "typescript", languageId: "javascript" });
    expect(lspTarget("/p/a.py")).toEqual({ language: "python", languageId: "python" });
  });
  it("never targets notes or unknown files", () => {
    expect(lspTarget("/n/note.md")).toBeNull();
    expect(lspTarget("/p/Makefile")).toBeNull();
  });
});

it("fileUri percent-encodes spaces, # and ?", () => {
  expect(fileUri("/p/my dir/a#b.ts")).toBe("file:///p/my%20dir/a%23b.ts");
  expect(fileUri("/p/a?.ts")).toBe("file:///p/a%3F.ts");
});

describe("clientFor", () => {
  it("starts one server per (language, root)", async () => {
    start.mockResolvedValue(1);
    const a = await clientFor("rust", "/r/one");
    const b = await clientFor("rust", "/r/one");
    expect(a).not.toBeNull();
    expect(b).toBe(a);
    expect(start).toHaveBeenCalledTimes(1);
    expect(lspState("rust", "/r/one")).toBe("ready");
  });

  it("missing server: null client, state missing", async () => {
    start.mockRejectedValue("missing: no language server installed for python");
    expect(await clientFor("python", "/r/two")).toBeNull();
    expect(lspState("python", "/r/two")).toBe("missing");
  });

  it("forbidden root: null client, no state", async () => {
    start.mockRejectedValue("forbidden: data folder");
    expect(await clientFor("rust", "/r/three")).toBeNull();
    expect(lspState("rust", "/r/three")).toBeUndefined();
  });

  it("failed start: state stopped", async () => {
    start.mockRejectedValue("failed: spawn");
    expect(await clientFor("rust", "/r/four")).toBeNull();
    expect(lspState("rust", "/r/four")).toBe("stopped");
  });

  it("restarts once after exit, then stops", async () => {
    start.mockResolvedValueOnce(10).mockResolvedValueOnce(11);
    await clientFor("typescript", "/r/five");
    handlers["lsp://exit"]({ payload: { id: 10 } });
    await vi.waitFor(() => expect(start).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(lspState("typescript", "/r/five")).toBe("ready"));
    handlers["lsp://exit"]({ payload: { id: 11 } });
    await vi.waitFor(() => expect(lspState("typescript", "/r/five")).toBe("stopped"));
    expect(start).toHaveBeenCalledTimes(2);
  });

  it("stopProject stops the root's servers and forgets them", async () => {
    start.mockResolvedValue(20);
    await clientFor("rust", "/r/six");
    stopProject("/r/six");
    expect(api.lspStop).toHaveBeenCalledWith(20);
    expect(lspState("rust", "/r/six")).toBeUndefined();
  });
});

it("claimFile allows one view per file", () => {
  expect(claimFile("file:///a.rs")).toBe(true);
  expect(claimFile("file:///a.rs")).toBe(false);
  releaseFile("file:///a.rs");
  expect(claimFile("file:///a.rs")).toBe(true);
});
