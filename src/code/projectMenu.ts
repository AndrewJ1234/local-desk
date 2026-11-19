import { CheckMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu } from "@tauri-apps/api/menu";
import { SPACE_COLORS, type SpaceColor } from "../browser/tabs";
import { projectName, type Project } from "./projects";

export type ProjectAct =
  | { kind: "switch"; path: string }
  | { kind: "open" }
  | { kind: "color"; color: SpaceColor }
  | { kind: "close" };

const label = (c: string) => c[0].toUpperCase() + c.slice(1);

export async function projectMenu(list: Project[], active: string, act: (a: ProjectAct) => void) {
  const current = list.find((p) => p.path === active);
  const items = [
    ...(await Promise.all(
      list.map((p) =>
        CheckMenuItem.new({
          text: projectName(p.path),
          checked: p.path === active,
          action: () => act({ kind: "switch", path: p.path }),
        }),
      ),
    )),
    await PredefinedMenuItem.new({ item: "Separator" }),
    await MenuItem.new({ text: "Open Project…", action: () => act({ kind: "open" }) }),
    await Submenu.new({
      text: "Color",
      items: await Promise.all(
        (Object.keys(SPACE_COLORS) as SpaceColor[]).map((c) =>
          CheckMenuItem.new({ text: label(c), checked: c === current?.color, action: () => act({ kind: "color", color: c }) }),
        ),
      ),
    }),
    ...(list.length > 1
      ? [await MenuItem.new({ text: `Close “${projectName(active)}”`, action: () => act({ kind: "close" }) })]
      : []),
  ];
  // ponytail: menus are not closed: closing right after popup() can drop the click; a few small resources per click.
  await (await Menu.new({ items })).popup();
}
