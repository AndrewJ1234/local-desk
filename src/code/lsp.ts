import { LSPClient, serverDiagnostics } from "@codemirror/lsp-client";
import { listen } from "@tauri-apps/api/event";
import * as api from "../lib/api";

export type LspLanguage = "rust" | "typescript" | "python";
export type LspState = "starting" | "ready" | "missing" | "stopped";

const BY_EXT: Record<string, { language: LspLanguage; languageId: string }> = {
  rs: { language: "rust", languageId: "rust" },
  ts: { language: "typescript", languageId: "typescript" },
  tsx: { language: "typescript", languageId: "typescriptreact" },
  js: { language: "typescript", languageId: "javascript" },
  jsx: { language: "typescript", languageId: "javascriptreact" },
  mjs: { language: "typescript", languageId: "javascript" },
  cjs: { language: "typescript", languageId: "javascript" },
  py: { language: "python", languageId: "python" },
};

/** The language server and LSP languageId for a file; null for notes and anything else. */
export function lspTarget(path: string): { language: LspLanguage; languageId: string } | null {
  const ext = /\.([^./]+)$/.exec(path)?.[1];
  return (ext && BY_EXT[ext]) || null;
}

export function fileUri(path: string): string {
  return "file://" + encodeURI(path).replace(/#/g, "%23").replace(/\?/g, "%3F");
}

interface Entry {
  language: LspLanguage;
  root: string;
  id: number | null;
  state: LspState | undefined;
  restarts: number;
  client: LSPClient | null;
  ready: Promise<LSPClient | null>;
}

const entries = new Map<string, Entry>();
const keyOf = (language: LspLanguage, root: string) => `${language}\0${root}`;
const messageHandlers = new Map<number, Set<(body: string) => void>>();
const subscribers = new Set<() => void>();
const notify = () => subscribers.forEach((f) => f());

function setState(e: Entry, state: LspState | undefined) {
  e.state = state;
  notify();
}

export function lspState(language: LspLanguage, root: string): LspState | undefined {
  return entries.get(keyOf(language, root))?.state;
}

/** For the status bar (useSyncExternalStore-style: call the returned function to unsubscribe). */
export function subscribeLsp(fn: () => void): () => void {
  subscribers.add(fn);
  return () => void subscribers.delete(fn);
}

// One pair of listeners for all servers; started on first use, before any server can send.
let listening: Promise<unknown> | null = null;
function listenOnce(): Promise<unknown> {
  listening ??= Promise.all([
    listen<{ id: number; body: string }>("lsp://message", (ev) =>
      messageHandlers.get(ev.payload.id)?.forEach((h) => h(ev.payload.body)),
    ),
    listen<{ id: number }>("lsp://exit", (ev) => {
      const e = [...entries.values()].find((x) => x.id === ev.payload.id);
      if (!e) return;
      messageHandlers.delete(ev.payload.id);
      e.id = null;
      if (e.restarts < 1) {
        e.restarts++;
        e.ready = launch(e);
      } else {
        setState(e, "stopped");
      }
    }),
  ]);
  return listening;
}

function transport(id: number) {
  return {
    send: (m: string) => void api.lspSend(id, m).catch(() => {}),
    subscribe: (h: (v: string) => void) => {
      const set = messageHandlers.get(id) ?? new Set();
      set.add(h);
      messageHandlers.set(id, set);
    },
    unsubscribe: (h: (v: string) => void) => void messageHandlers.get(id)?.delete(h),
  };
}

async function launch(e: Entry): Promise<LSPClient | null> {
  setState(e, "starting");
  await listenOnce();
  let id: number;
  try {
    id = await api.lspStart(e.language, e.root);
  } catch (err) {
    const msg = String(err);
    setState(e, msg.startsWith("missing:") ? "missing" : msg.startsWith("forbidden:") ? undefined : "stopped");
    return null;
  }
  e.id = id;
  // After a crash the same client reconnects, so editors that already hold its plugin keep working.
  const client = (e.client ??= new LSPClient({
    rootUri: fileUri(e.root),
    timeout: 3000,
    extensions: [serverDiagnostics()],
    ...(e.language === "typescript" ? { initializationOptions: { disableAutomaticTypingAcquisition: true } } : {}),
  }));
  const t = transport(id);
  // The handshake times out after 3 s; a slow first start (big Rust project) gets one more try.
  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt) client.disconnect();
    client.connect(t);
    try {
      await client.initializing;
      setState(e, "ready");
      return client;
    } catch {
      // try again, then give up
    }
  }
  setState(e, "stopped");
  return null;
}

/** The client for a project's server, started on first use; null when there is none (missing, refused, failed). */
export function clientFor(language: LspLanguage, root: string): Promise<LSPClient | null> {
  const key = keyOf(language, root);
  let e = entries.get(key);
  if (!e) {
    e = { language, root, id: null, state: undefined, restarts: 0, client: null, ready: Promise.resolve(null) };
    entries.set(key, e);
    e.ready = launch(e);
  }
  return e.ready;
}

/** Stops every server of a closed project. */
export function stopProject(root: string): void {
  for (const [key, e] of entries) {
    if (e.root !== root) continue;
    entries.delete(key);
    if (e.id !== null) {
      messageHandlers.delete(e.id);
      void api.lspStop(e.id).catch(() => {});
    }
    e.client?.disconnect();
  }
  notify();
}

// The client refuses two views of one file, so only the first view of a file gets the plugin.
const claimed = new Set<string>();
export function claimFile(uri: string): boolean {
  if (claimed.has(uri)) return false;
  claimed.add(uri);
  return true;
}
export function releaseFile(uri: string): void {
  claimed.delete(uri);
}
