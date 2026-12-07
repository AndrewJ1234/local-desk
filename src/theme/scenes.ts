// Pixel-art scenes for the three pixel themes, shown in empty tabs when the scene toggle is on.
import harbor from "./scenes/harbor-lights.svg";
import neon from "./scenes/neon-night.svg";
import sunny from "./scenes/sunny-room.svg";
import type { ThemeId } from "./themes";

const SCENES: Partial<Record<ThemeId, string>> = {
  "neon-night": neon,
  "harbor-lights": harbor,
  "sunny-room": sunny,
};

export const sceneFor = (id: ThemeId, sceneOn: boolean): string | null =>
  sceneOn ? (SCENES[id] ?? null) : null;
