import { useEffect, useState } from "react";
import type { IDockviewHeaderActionsProps } from "dockview-react";
import { Icon } from "./Icon";
import { addTerminal, type PaneParams } from "./panes";
import { getSettings } from "../lib/api";

/** Right side of a terminal group's tab bar (like Cursor): new terminal, new terminal running
 *  the AI command from settings (default `claude`), split right, maximize/restore. Hidden while the group shows a non-terminal. */
export function TerminalActions({ containerApi, api, group, activePanel }: IDockviewHeaderActionsProps) {
  const [max, setMax] = useState(() => api.isMaximized());
  useEffect(() => {
    const sub = containerApi.onDidMaximizedGroupChange(() => setMax(api.isMaximized()));
    return () => sub.dispose();
  }, [containerApi, api]);

  if ((activePanel?.params as PaneParams | undefined)?.kind !== "terminal") return null;
  const btn = (label: string, icon: Parameters<typeof Icon>[0]["name"], onClick: () => void | Promise<void>) => (
    <button className="term-action" title={label} aria-label={label} onClick={() => void onClick()}>
      <Icon name={icon} size={14} />
    </button>
  );
  return (
    <div className="term-actions">
      {btn("New terminal", "plus", () => addTerminal(containerApi, group))}
      {btn("New AI terminal", "sparkle", async () => {
        addTerminal(containerApi, group, { run: (await getSettings()).ai_command });
      })}
      {btn("Split terminal", "split", () => addTerminal(containerApi, group, { right: true }))}
      {max
        ? btn("Restore panel size", "restore", () => api.exitMaximized())
        : btn("Maximize panel", "maximize", () => api.maximize())}
    </div>
  );
}
