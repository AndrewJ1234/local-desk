// Cursor / VS Code terminal keys on macOS: ⌘← start of line, ⌘→ end of line, ⌘⌫ delete to line start.
// xterm sends nothing for ⌘ keys, so these become the shell's own control characters.
const CMD_KEYS: Record<string, string> = { ArrowLeft: "\x01", ArrowRight: "\x05", Backspace: "\x15" };

type KeyLike = { key: string; metaKey: boolean; ctrlKey: boolean; altKey: boolean; shiftKey: boolean };

export function terminalKeyText(e: KeyLike): string | null {
  if (!e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return null;
  return CMD_KEYS[e.key] ?? null;
}
