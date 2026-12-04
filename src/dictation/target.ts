// Where dictated text goes, decided from what had focus when dictation started (spec §4).
export type TargetInfo = { inEditor: boolean; editorConnected: boolean; termId: number | null; isTextInput: boolean };
export type Target = { kind: "editor" } | { kind: "terminal"; id: number } | { kind: "input" } | { kind: "today" };

export function resolveTarget(info: TargetInfo): Target {
  if (info.inEditor) return info.editorConnected ? { kind: "editor" } : { kind: "today" };
  if (info.termId !== null) return { kind: "terminal", id: info.termId };
  if (info.isTextInput) return { kind: "input" };
  return { kind: "today" };
}

/** Text goes in after `before`; add one space unless at the start or after whitespace. */
export function joinText(before: string, text: string): string {
  return before === "" || /\s$/.test(before) ? text : ` ${text}`;
}

/** The terminal runs a line on Return, so dictated text never carries a newline. */
export function terminalText(text: string): string {
  return text.replace(/[\r\n]+/g, " ").trimEnd();
}

type KeyLike = { key: string; code: string; altKey: boolean; metaKey: boolean; ctrlKey: boolean; shiftKey: boolean };

/** `accel` like `Alt+Space` or `CmdOrCtrl+Shift+D`. Keys compare by `code`, since Option changes `key`. */
export function matchesShortcut(e: KeyLike, accel: string): boolean {
  const parts = accel.split("+").map((p) => p.trim().toLowerCase());
  const key = parts.pop() ?? "";
  const has = (...names: string[]) => names.some((n) => parts.includes(n));
  // macOS app: CmdOrCtrl means ⌘.
  if (e.metaKey !== has("cmdorctrl", "cmd", "command", "super", "meta")) return false;
  if (e.ctrlKey !== has("ctrl", "control")) return false;
  if (e.altKey !== has("alt", "option")) return false;
  if (e.shiftKey !== has("shift")) return false;
  const code = e.code.toLowerCase();
  return code === key || code === `key${key}` || code === `digit${key}`;
}
