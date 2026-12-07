import type { ITheme } from "@xterm/xterm";
import { isLight } from "../theme/derive";
import type { Base8, ThemeId } from "../theme/themes";

/** macOS dark palette; mirrors the :root tokens in styles.css (xterm needs literal colours). */
export const DARK = {
  background: "#0d0d0d",
  foreground: "#dcdce0",
  cursor: "#f5f5f7",
  cursorAccent: "#0d0d0d",
  selectionBackground: "#0a84ff61",
  black: "#48484a",
  red: "#ff6961",
  green: "#67d17a",
  yellow: "#f5c84c",
  blue: "#5ca8ff",
  magenta: "#d38cff",
  cyan: "#5dd8ff",
  white: "#dcdce0",
  brightBlack: "#8e8e93",
  brightRed: "#ff8a80",
  brightGreen: "#8ee59d",
  brightYellow: "#ffdd75",
  brightBlue: "#84bfff",
  brightMagenta: "#e2adff",
  brightCyan: "#8ae4ff",
  brightWhite: "#ffffff",
};

/** Pink theme: VS Code "Light+" terminal colours on white; mirrors theme/pink.css. */
export const PINK = {
  background: "#ffffff",
  foreground: "#3b3b3b",
  cursor: "#3b3b3b",
  cursorAccent: "#ffffff",
  selectionBackground: "#fd467438",
  black: "#000000",
  red: "#cd3131",
  green: "#00bc00",
  yellow: "#949800",
  blue: "#0451a5",
  magenta: "#bc05bc",
  cyan: "#0598bc",
  white: "#555555",
  brightBlack: "#666666",
  brightRed: "#cd3131",
  brightGreen: "#14ce14",
  brightYellow: "#b5ba00",
  brightBlue: "#0451a5",
  brightMagenta: "#bc05bc",
  brightCyan: "#0598bc",
  brightWhite: "#a5a5a5",
};

/** xterm colours for the active theme: Dark/Pink verbatim, others take their base colours over the matching ANSI set. */
export function terminalTheme(id: ThemeId, custom: Base8 | null, base: Base8): ITheme {
  if (!custom && id === "dark") return DARK;
  if (!custom && id === "pink") return PINK;
  return {
    ...(isLight(base.bg) ? PINK : DARK),
    background: base.bg,
    foreground: base.text,
    cursor: base.text,
    cursorAccent: base.bg,
    selectionBackground: base.accent + "59",
  };
}
