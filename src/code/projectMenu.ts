import { SPACE_COLORS, type SpaceColor } from "../browser/tabs";
import type { PopItem } from "../shell/PopMenu";
import { projectName, type Project } from "./projects";

export type ProjectAct =
  | { kind: "switch"; path: string }
  | { kind: "open" }
  | { kind: "color"; color: SpaceColor }
  | { kind: "close" };

const label = (c: string) => c[0].toUpperCase() + c.slice(1);

/** Projects (checked = active), then Open, a row of color swatches for the active one, and Close. */
export function projectItems(list: Project[], active: string, act: (a: ProjectAct) => void): PopItem[] {
  const current = list.find((p) => p.path === active);
  return [
    ...list.map((p) => ({
      label: projectName(p.path),
      checked: p.path === active,
      onSelect: () => act({ kind: "switch", path: p.path }),
    })),
    "separator",
    { label: "Open Project…", onSelect: () => act({ kind: "open" }) },
    {
      swatches: (Object.keys(SPACE_COLORS) as SpaceColor[]).map((c) => ({
        color: SPACE_COLORS[c],
        label: label(c),
        checked: c === current?.color,
        onSelect: () => act({ kind: "color", color: c }),
      })),
    },
    ...(list.length > 1 ? [{ label: `Close “${projectName(active)}”`, onSelect: () => act({ kind: "close" }) }] : []),
  ];
}
