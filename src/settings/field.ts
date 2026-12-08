import { errorText } from "../lib/api";

export type SectionId = "general" | "projects" | "editor" | "theme" | "shortcuts" | "journal" | "weather" | "privacy";

export const SECTIONS: ReadonlyArray<{ id: SectionId; label: string }> = [
  { id: "general", label: "General" },
  { id: "projects", label: "Projects" },
  { id: "editor", label: "Editor" },
  { id: "theme", label: "Appearance" },
  { id: "shortcuts", label: "Shortcuts" },
  { id: "journal", label: "Journal" },
  { id: "weather", label: "Weather" },
  { id: "privacy", label: "Privacy & access" },
];

export async function saveField<T>(
  next: T,
  current: T,
  save: (v: T) => Promise<unknown>,
): Promise<string | null> {
  const same =
    typeof next === "string" && typeof current === "string"
      ? next.trim() === current.trim()
      : next === current;
  if (same) return null;
  try {
    await save(next);
    return null;
  } catch (e) {
    return errorText(e);
  }
}

export async function saveNudgeTime(
  time: string,
  s: { nudge_enabled: boolean; nudge_time: string },
  setNudge: (on: boolean, t: string) => Promise<void>,
): Promise<string | null> {
  return saveField(time, s.nudge_time, (t) => setNudge(s.nudge_enabled, t));
}
