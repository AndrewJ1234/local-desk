import { useEffect, useState } from "react";
import type { IDockviewHeaderActionsProps } from "dockview-react";
import { Icon } from "./Icon";
import { PopMenu } from "./PopMenu";
import { addTerminal, type PaneParams } from "./panes";
import { getSettings } from "../lib/api";
import { keyFor } from "./appActions";

/** Right side of a terminal group's tab bar (like Cursor): new terminal, new terminal running
 *  the AI command from settings (default `claude`), split right, maximize/restore. Hidden while the group shows a non-terminal. */
export function TerminalActions({ containerApi, api, group, activePanel }: IDockviewHeaderActionsProps) {
  const [max, setMax] = useState(() => api.isMaximized());
  const [menuAt, setMenuAt] = useState<DOMRect | null>(null);
  useEffect(() => {
    const sub = containerApi.onDidMaximizedGroupChange(() => setMax(api.isMaximized()));
    return () => sub.dispose();
  }, [containerApi, api]);

  if ((activePanel?.params as PaneParams | undefined)?.kind !== "terminal") return null;
  const newAi = async () => addTerminal(containerApi, group, { run: (await getSettings()).ai_command });
  const btn = (
    label: string,
    icon: Parameters<typeof Icon>[0]["name"],
    onClick: (e: React.MouseEvent<HTMLButtonElement>) => void | Promise<void>,
  ) => (
    <button className="term-action" title={label} aria-label={label} onClick={(e) => void onClick(e)}>
      <Icon name={icon} size={14} />
    </button>
  );
  return (
    <div className="term-actions">
      {btn(`New terminal (${keyFor("toggle-terminal")})`, "plus", (e) => setMenuAt(e.currentTarget.getBoundingClientRect()))}
      {btn(`New AI terminal (${keyFor("new-ai-terminal")})`, "sparkle", newAi)}
      {btn("Split terminal", "split", () => addTerminal(containerApi, group, { right: true }))}
      {max
        ? btn("Restore panel size", "restore", () => api.exitMaximized())
        : btn("Maximize panel", "maximize", () => api.maximize())}
      {menuAt && (
        <PopMenu
          at={menuAt}
          onClose={() => setMenuAt(null)}
          items={[
            { label: "New Terminal", hint: keyFor("toggle-terminal"), onSelect: () => addTerminal(containerApi, group) },
            { label: "New AI Terminal", hint: keyFor("new-ai-terminal"), onSelect: () => void newAi() },
          ]}
        />
      )}
    </div>
  );
}
