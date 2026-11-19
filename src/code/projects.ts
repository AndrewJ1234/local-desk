// Pure rules for the list of open code projects (kept in localStorage "codeProjects").
import { SPACE_COLORS, type SpaceColor } from "../browser/tabs";

export type Project = { path: string; color: SpaceColor };

const COLORS = Object.keys(SPACE_COLORS) as SpaceColor[];
const KEY = "codeProjects";

const nextColor = (list: Project[]): SpaceColor =>
  COLORS.find((c) => !list.some((p) => p.color === c)) ?? COLORS[list.length % COLORS.length];

export function addProject(list: Project[], path: string): Project[] {
  return list.some((p) => p.path === path) ? list : [...list, { path, color: nextColor(list) }];
}

export function removeProject(list: Project[], path: string): Project[] {
  return list.length <= 1 ? list : list.filter((p) => p.path !== path);
}

export function setColor(list: Project[], path: string, color: SpaceColor): Project[] {
  return list.map((p) => (p.path === path ? { ...p, color } : p));
}

export function projectName(path: string): string {
  return path.split("/").filter(Boolean).pop() ?? path;
}

export function loadProjects(active: string | null): Project[] {
  let list: Project[] = [];
  try {
    const raw = JSON.parse(globalThis.localStorage.getItem(KEY) ?? "[]");
    if (Array.isArray(raw)) {
      list = raw.filter(
        (p): p is Project => typeof p?.path === "string" && COLORS.includes(p.color),
      );
    }
  } catch {
    list = [];
  }
  return active === null ? list : addProject(list, active);
}

export function saveProjects(list: Project[]): void {
  try {
    globalThis.localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    // storage unavailable: the list just won't persist
  }
}
