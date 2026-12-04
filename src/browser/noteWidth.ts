export const NOTE_MIN = 240;
export const NOTE_DEFAULT = 360;

/** Note panel width: at least 240 px, at most 60 % of the Browser row (the minimum wins on a very narrow row). */
export function clampNoteWidth(px: number, rowWidth: number): number {
  return Math.round(Math.max(NOTE_MIN, Math.min(px, rowWidth * 0.6)));
}
