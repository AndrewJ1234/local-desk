import { CheckMenuItem, Menu, MenuItem, PredefinedMenuItem } from "@tauri-apps/api/menu";
import type { Space, Tab } from "./tabs";

export type SpaceAct = { kind: "switch"; id: number } | { kind: "new" } | { kind: "rename" } | { kind: "delete" };
export type TabAct = "keep" | "duplicate" | "close" | "close-others";

// The accelerator text is display only: a popup menu registers no key; the real keys are the Browser menu's.
export async function spaceMenu(spaces: Space[], current: number, act: (a: SpaceAct) => void) {
  const name = spaces.find((s) => s.id === current)?.name ?? "";
  const items = [
    ...(await Promise.all(
      spaces.map((s, i) =>
        CheckMenuItem.new({
          text: s.name,
          checked: s.id === current,
          accelerator: i < 9 ? `Ctrl+${i + 1}` : undefined,
          action: () => act({ kind: "switch", id: s.id }),
        }),
      ),
    )),
    await PredefinedMenuItem.new({ item: "Separator" }),
    await MenuItem.new({ text: "New Space…", action: () => act({ kind: "new" }) }),
    await MenuItem.new({ text: `Rename “${name}”…`, action: () => act({ kind: "rename" }) }),
    ...(spaces.length > 1
      ? [await MenuItem.new({ text: `Delete “${name}”…`, action: () => act({ kind: "delete" }) })]
      : []),
  ];
  // ponytail: menus are not closed: closing right after popup() can drop the click; a few small resources per click.
  await (await Menu.new({ items })).popup();
}

export async function tabMenu(tab: Tab, act: (a: TabAct) => void) {
  const items = [
    await MenuItem.new({ text: tab.keep_awake ? "Let It Sleep" : "Keep Awake", action: () => act("keep") }),
    await MenuItem.new({ text: "Duplicate Tab", action: () => act("duplicate") }),
    await PredefinedMenuItem.new({ item: "Separator" }),
    await MenuItem.new({ text: "Close Tab", action: () => act("close") }),
    await MenuItem.new({ text: "Close Other Tabs", action: () => act("close-others") }),
  ];
  // ponytail: menus are not closed: closing right after popup() can drop the click; a few small resources per click.
  await (await Menu.new({ items })).popup();
}
