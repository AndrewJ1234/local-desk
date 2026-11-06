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
export interface NoteMeta {
  path: string;
  rel: string;
  modified_ms: number;
}

export const getSettings = () => invoke<Settings>("get_settings");
export const setProjectDir = (path: string) => invoke<string>("set_project_dir", { path });
export const listDir = (path: string) => invoke<Entry[]>("list_dir", { path });
export const listNotes = () => invoke<NoteMeta[]>("list_notes");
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
