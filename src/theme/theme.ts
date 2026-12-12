import { emit } from "../lib/events";
import { deriveTokens, isLight } from "./derive";
import { findTheme, type Base8, type ThemeId } from "./themes";

// The app theme: a UI preference, kept in localStorage like the other layout choices.
// `<html data-theme="…">` names the theme; derived tokens go inline on <html>.
// Uncustomized Dark and Pink keep their hand-tuned CSS, so they set no inline tokens.

const KEY = "theme";
const CUSTOM = "theme-custom";
const SCENE = "theme-scene";
const HEX = /^#[0-9a-f]{6}$/i;
const FIELDS: (keyof Base8)[] = ["bg", "side", "raised", "text", "muted", "accent", "string", "keyword"];

export function loadTheme(): ThemeId {
  const id = globalThis.localStorage?.getItem(KEY) ?? "";
  return findTheme(id)?.id ?? "dark";
}

/** Custom colors for the current theme, or null if absent, corrupt, or saved for another theme. */
export function loadCustom(): Base8 | null {
  try {
    const raw = JSON.parse(globalThis.localStorage?.getItem(CUSTOM) ?? "null");
    if (!raw || raw.base !== loadTheme() || !raw.colors) return null;
    if (!FIELDS.every((f) => typeof raw.colors[f] === "string" && HEX.test(raw.colors[f]))) return null;
    return Object.fromEntries(FIELDS.map((f) => [f, raw.colors[f]])) as Base8;
  } catch {
    return null;
  }
}

export function activeBase(): Base8 {
  return loadCustom() ?? findTheme(loadTheme())!.base;
}

/** How strongly the pixel scene shows: off, a faint backdrop, or full strength. */
export type SceneLevel = "off" | "subtle" | "full";

export function loadScene(): SceneLevel {
  const v = globalThis.localStorage?.getItem(SCENE);
  // "on" is the old on/off switch; it reads as the new faint backdrop.
  return v === "full" ? "full" : v === "subtle" || v === "on" ? "subtle" : "off";
}

function apply(): void {
  const root = document.documentElement;
  const id = loadTheme();
  root.dataset.theme = id;
  const base = activeBase();
  const tokens = deriveTokens(base, findTheme(id)!.second);
  if ((id === "dark" || id === "pink") && !loadCustom()) {
    for (const k of Object.keys(tokens)) root.style.removeProperty(k);
    root.style.removeProperty("color-scheme");
    return;
  }
  for (const [k, v] of Object.entries(tokens)) root.style.setProperty(k, v);
  root.style.colorScheme = isLight(base.bg) ? "light" : "dark";
}

function changed(): void {
  apply();
  emit("theme-changed");
}

export function setTheme(id: ThemeId): void {
  globalThis.localStorage.setItem(KEY, id);
  globalThis.localStorage.removeItem(CUSTOM);
  changed();
}

export function setCustom(colors: Base8): void {
  globalThis.localStorage.setItem(CUSTOM, JSON.stringify({ base: loadTheme(), colors }));
  changed();
}

export function resetCustom(): void {
  globalThis.localStorage.removeItem(CUSTOM);
  changed();
}

export function setScene(level: SceneLevel): void {
  if (level !== "off") globalThis.localStorage.setItem(SCENE, level);
  else globalThis.localStorage.removeItem(SCENE);
  changed();
}

/** Run once per window before the first render. Other windows follow a change through the storage event. */
export function initTheme(): void {
  apply();
  window.addEventListener("storage", (e) => {
    if (e.key !== KEY && e.key !== CUSTOM && e.key !== SCENE) return;
    changed();
  });
}
