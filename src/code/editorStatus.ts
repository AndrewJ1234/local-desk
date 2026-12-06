import { useSyncExternalStore } from "react";
import { lspState, subscribeLsp, type LspLanguage, type LspState } from "./lsp";

export function formatProblems(errors: number, warnings: number): string {
  return `⊗ ${errors}  ⚠ ${warnings}`;
}

export function languageName(language: LspLanguage, path: string): string {
  if (language === "rust") return "Rust";
  if (language === "python") return "Python";
  return /\.(ts|tsx)$/.test(path) ? "TypeScript" : "JavaScript";
}

/** Status-bar hint for a server that is not running fine; null when ready or unknown. */
export function formatLspHint(name: string, state: LspState | undefined): string | null {
  if (state === "missing") return `${name}: no language server`;
  if (state === "starting") return `${name}: starting…`;
  if (state === "stopped") return `${name}: stopped`;
  return null;
}

export function installHint(language: LspLanguage): string {
  return {
    rust: "rustup component add rust-analyzer",
    typescript: "npm i -g typescript-language-server typescript",
    python: "npm i -g pyright",
  }[language];
}

export interface EditorStatus {
  line: number;
  col: number;
  errors: number;
  warnings: number;
  /** Null for files without a language server (no counts, no name). */
  lang: { language: LspLanguage; name: string; root: string } | null;
  /** Opens the editor's problem list. */
  openProblems(): void;
}

let current: { id: string; status: EditorStatus } | null = null;
const listeners = new Set<() => void>();

/** The active Code editor publishes its status here for the status bar; null withdraws it. */
export function setEditorStatus(id: string, status: EditorStatus | null): void {
  if (status) {
    const p = current?.status;
    // Typing fires this on every keystroke; only a changed line, count or language needs a re-render.
    if (p && current?.id === id && p.line === status.line && p.col === status.col && p.errors === status.errors && p.warnings === status.warnings && p.lang?.name === status.lang?.name && p.lang?.root === status.lang?.root) return;
    current = { id, status };
  }
  else if (current?.id === id) current = null;
  else return;
  listeners.forEach((l) => l());
}

export function useEditorStatus(): EditorStatus | null {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    () => current?.status ?? null,
  );
}

/** Live hint ("Rust: no language server") for the status bar; null when the server is fine. */
export function useLspHint(lang: EditorStatus["lang"]): string | null {
  const state = useSyncExternalStore(subscribeLsp, () => (lang ? lspState(lang.language, lang.root) : undefined));
  return lang ? formatLspHint(lang.name, state) : null;
}
