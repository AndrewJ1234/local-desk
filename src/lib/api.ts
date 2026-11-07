import { invoke } from "@tauri-apps/api/core";

export interface Settings {
  project_dir: string | null;
  capture_shortcut: string;
  launch_at_login: boolean;
}
export interface Entry {
  name: string;
  path: string;
  is_dir: boolean;
  modified_ms: number;
}
export interface FileHit {
  path: string;
  rel: string;
  root: "project" | "notes";
}
export interface NoteMeta {
  path: string;
  rel: string;
  modified_ms: number;
}

export const getSettings = () => invoke<Settings>("get_settings");
export const setProjectDir = (path: string) => invoke<string>("set_project_dir", { path });
export const listDir = (path: string) => invoke<Entry[]>("list_dir", { path });
export const listNotes = () => invoke<NoteMeta[]>("list_notes");
export const listFiles = () => invoke<FileHit[]>("list_files");
export const readText = (path: string) => invoke<string>("read_text", { path });
export const writeText = (path: string, content: string) =>
  invoke<void>("write_text", { path, content });
export const createNote = (name: string) => invoke<string>("create_note", { name });

export interface Capture {
  time: string;
  text: string;
  line: number;
}
export const capture = (text: string) => invoke<Capture | null>("capture", { text });
export const todayCaptures = () => invoke<Capture[]>("today_captures");
export const todayPath = () => invoke<string>("today_path");

import { listen, type UnlistenFn } from "@tauri-apps/api/event";

export interface TermInfo {
  id: number;
  cwd: string;
}
export const termSpawn = (cols: number, rows: number, cwd?: string) =>
  invoke<TermInfo>("term_spawn", { cols, rows, cwd: cwd ?? null });
export const termWrite = (id: number, data: string) => invoke<void>("term_write", { id, data });
export const termResize = (id: number, cols: number, rows: number) =>
  invoke<void>("term_resize", { id, cols, rows });
export const termKill = (id: number) => invoke<void>("term_kill", { id });
/** All terminals' output; register before `termSpawn` so no early output is missed. */
export const onTermOutput = (cb: (id: number, data: string) => void): Promise<UnlistenFn> =>
  listen<{ id: number; data: string }>("term://output", (e) => cb(e.payload.id, e.payload.data));
export const onTermExit = (cb: (id: number) => void): Promise<UnlistenFn> =>
  listen<{ id: number }>("term://exit", (e) => cb(e.payload.id));

export const setCaptureShortcut = (accel: string) =>
  invoke<void>("set_capture_shortcut", { accel });
export const setLaunchAtLogin = (on: boolean) => invoke<void>("set_launch_at_login", { on });
export const hideCapture = () => invoke<void>("hide_capture");
