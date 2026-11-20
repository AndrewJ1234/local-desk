import type { LogicalPosition } from "@tauri-apps/api/dpi";
import { CheckMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu } from "@tauri-apps/api/menu";
import { basename } from "../shell/panes";
import { menuTitle } from "./folders";
import type { Folder, Page, Space, Tab } from "./tabs";
import { isPrivate } from "./privateTabs";

export type SpaceAct = { kind: "switch"; id: number } | { kind: "new" } | { kind: "rename" } | { kind: "delete" };
export type TabAct = "save" | "keep" | "duplicate" | "close" | "close-others";

// The accelerator text is display only: a popup menu registers no key; the real keys are the Browser menu's.
export async function spaceMenu(spaces: Space[], current: number, at: LogicalPosition, act: (a: SpaceAct) => void) {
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
  await (await Menu.new({ items })).popup(at);
}

export async function tabMenu(tab: Tab, act: (a: TabAct) => void) {
  // A private tab is never saved and never kept awake: those two items are not offered.
  const stored = isPrivate(tab.id)
    ? []
    : [
        await MenuItem.new({ text: "Save to Folder…", enabled: tab.url !== "", action: () => act("save") }),
        await PredefinedMenuItem.new({ item: "Separator" }),
        await MenuItem.new({ text: tab.keep_awake ? "Let It Sleep" : "Keep Awake", action: () => act("keep") }),
      ];
  const items = [
    ...stored,
    await MenuItem.new({ text: "Duplicate Tab", action: () => act("duplicate") }),
    await PredefinedMenuItem.new({ item: "Separator" }),
    await MenuItem.new({ text: "Close Tab", action: () => act("close") }),
    await MenuItem.new({ text: "Close Other Tabs", action: () => act("close-others") }),
  ];
  // ponytail: menus are not closed: closing right after popup() can drop the click; a few small resources per click.
  await (await Menu.new({ items })).popup();
}

export async function sealMenu(secure: boolean, blocking: boolean, act: (off: boolean) => void) {
  const items = [
    await MenuItem.new({ text: secure ? "Secure connection" : "Not secure", enabled: false }),
    await PredefinedMenuItem.new({ item: "Separator" }),
    await CheckMenuItem.new({ text: "Block Ads on This Site", checked: blocking, action: () => act(blocking) }),
  ];
  // ponytail: menus are not closed: closing right after popup() can drop the click; a few small resources per click.
  await (await Menu.new({ items })).popup();
}

export async function plusMenu(act: () => void) {
  // ponytail: menus are not closed: closing right after popup() can drop the click; a few small resources per click.
  await (await Menu.new({ items: [await MenuItem.new({ text: "New Private Tab", action: act })] })).popup();
}

export type FolderAct = { kind: "open"; url: string } | { kind: "open-all"; folder: number } | { kind: "note"; path: string };
export type CardTarget = { kind: "page"; id: number } | { kind: "folder"; id: number };
export type CardAct = "remove" | "rename" | "delete";

export async function foldersMenu(folders: Folder[], pages: Page[], act: (a: FolderAct) => void, notes: string[] = []) {
  const items: (Submenu | MenuItem | PredefinedMenuItem)[] = folders.length
    ? await Promise.all(
        folders.map(async (f) => {
          const mine = pages.filter((p) => p.folder === f.id);
          return Submenu.new({
            text: f.name,
            items: mine.length
              ? [
                  ...(await Promise.all(
                    mine.map((p) =>
                      MenuItem.new({ text: menuTitle(p.title || p.url), action: () => act({ kind: "open", url: p.url }) }),
                    ),
                  )),
                  await PredefinedMenuItem.new({ item: "Separator" }),
                  await MenuItem.new({ text: "Open All in Tabs", action: () => act({ kind: "open-all", folder: f.id }) }),
                ]
              : [await MenuItem.new({ text: "No pages", enabled: false })],
          });
        }),
      )
    : notes.length
      ? []
      : [await MenuItem.new({ text: "No folders yet. Press ⌘S on a page.", enabled: false })];
  if (folders.length && notes.length) items.push(await PredefinedMenuItem.new({ item: "Separator" }));
  for (const path of notes) {
    const name = basename(path).replace(/\.md$/, "");
    items.push(await MenuItem.new({ text: `${menuTitle(name)} — Open Beside`, action: () => act({ kind: "note", path }) }));
  }
  // ponytail: menus are not closed: closing right after popup() can drop the click; a few small resources per click.
  await (await Menu.new({ items })).popup();
}

export async function cardMenu(target: CardTarget, act: (a: CardAct) => void) {
  const items =
    target.kind === "page"
      ? [await MenuItem.new({ text: "Remove from Folder", action: () => act("remove") })]
      : [
          await MenuItem.new({ text: "Rename…", action: () => act("rename") }),
          await MenuItem.new({ text: "Delete Folder…", action: () => act("delete") }),
        ];
  // ponytail: menus are not closed: closing right after popup() can drop the click; a few small resources per click.
  await (await Menu.new({ items })).popup();
}
