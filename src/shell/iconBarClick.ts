export type SidebarPanel = "files" | "search" | "git";

/** Git is a Code-only panel. */
export const iconsFor = (ws: "code" | "notes"): SidebarPanel[] =>
  ws === "code" ? ["files", "search", "git"] : ["files", "search"];

/** Clicking an inactive icon shows its panel; clicking the active one hides the sidebar. */
export function iconBarClick(
  clicked: SidebarPanel,
  active: SidebarPanel,
  open: boolean,
): { panel: SidebarPanel; open: boolean } {
  return { panel: clicked, open: !(clicked === active && open) };
}
