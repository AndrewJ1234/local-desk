export type EditorState = { dirty: boolean; diskChanged: boolean };

export function onDiskChange(s: EditorState): { action: "reload" | "banner" } {
  return s.dirty ? { action: "banner" } : { action: "reload" };
}

export function canSave(s: EditorState): boolean {
  return !s.diskChanged;
}

export function resolve(s: EditorState, choice: "reload" | "keepMine"): EditorState {
  return choice === "reload"
    ? { dirty: false, diskChanged: false }
    : { dirty: s.dirty, diskChanged: false };
}
