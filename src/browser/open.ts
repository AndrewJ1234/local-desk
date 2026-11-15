import { shell } from "../shell/actions";
import { emit } from "../lib/events";

let pending: string | null = null;

/** Opens a web link in the Browser workspace. Only http(s) links pass; Rust checks again on load. */
export function openInBrowser(url: string): void {
  if (!/^https?:\/\//i.test(url)) return;
  pending = url;
  shell.switchWorkspace("browser");
  // Wait one frame so the Browser workspace is on screen before it measures its page area.
  requestAnimationFrame(() => setTimeout(() => emit("browser-open"), 0));
}

export function takePendingUrl(): string | null {
  const url = pending;
  pending = null;
  return url;
}
