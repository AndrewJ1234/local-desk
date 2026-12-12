// The File and View menu actions: one list (src/actions.json) read by the native menu (Rust) and the UI.
import actions from "../actions.json";

export interface AppAction {
  id: string;
  label: string;
  key: string;
  menu: "file" | "view";
  same_as?: string;
}

export const APP_ACTIONS: AppAction[] = actions.filter((a): a is AppAction => a !== "separator");

const GLYPHS: [string[], string][] = [
  [["Ctrl"], "⌃"],
  [["Alt"], "⌥"],
  [["CmdOrCtrl", "Cmd"], "⌘"],
  [["Shift"], "⇧"],
];

// "CmdOrCtrl+Shift+F" -> "⌘⇧F" (modifiers in the order ⌃⌥⌘⇧, then the key; matches the menu's existing labels).
export function keyLabel(accel: string): string {
  if (accel === "RightAlt") return "double-tap right ⌥";
  const parts = accel.split("+");
  const key = parts.pop() ?? "";
  const known = GLYPHS.flatMap(([names]) => names);
  if (parts.some((p) => !known.includes(p))) throw new Error(`unknown modifier in ${accel}`);
  return GLYPHS.filter(([names]) => names.some((n) => parts.includes(n))).map(([, g]) => g).join("") + key;
}

export function keyFor(id: string): string {
  const a = APP_ACTIONS.find((x) => x.id === id);
  if (!a) throw new Error(`unknown action: ${id}`);
  return keyLabel(a.key);
}

let handlers: Record<string, () => void> | null = null;
export const registerAppActions = (h: Record<string, () => void>) => void (handlers = h);
export const runAppAction = (id: string) => handlers?.[id]?.();
