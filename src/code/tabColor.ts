// A terminal tab's color: its own space color if set, else its project's color.
import { SPACE_COLORS, type SpaceColor } from "../browser/tabs";

export const isSpaceColor = (c: unknown): c is SpaceColor => typeof c === "string" && Object.keys(SPACE_COLORS).includes(c);

export function tabColor(own: unknown, projectColor: string): string {
  return isSpaceColor(own) ? SPACE_COLORS[own] : projectColor;
}

/** The terminal theme with the cursor and the selection (35%, "59" alpha) in the tab's color. */
export function withTabColor<T extends object>(theme: T, color: string): T {
  return color ? { ...theme, cursor: color, selectionBackground: `${color}59` } : theme;
}
