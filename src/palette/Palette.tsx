import { useEffect } from "react";
import { Command } from "cmdk";
import { COMMANDS } from "./commands";

export function Palette(props: { open: boolean; onClose: () => void }) {
  useEffect(() => {
    if (!props.open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") props.onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [props.open, props.onClose]);

  if (!props.open) return null;

  return (
    <div className="palette-backdrop" onClick={props.onClose}>
      <div className="palette" onClick={(e) => e.stopPropagation()}>
        <Command label="Command palette">
          <Command.Input autoFocus placeholder="Type a command…" />
          <Command.List>
            <Command.Empty>No matching commands</Command.Empty>
            <Command.Group heading="Commands">
              {COMMANDS.map((c) => (
                <Command.Item
                  key={c.id}
                  value={c.label}
                  onSelect={() => {
                    props.onClose();
                    void c.run();
                  }}
                >
                  {c.label}
                </Command.Item>
              ))}
            </Command.Group>
          </Command.List>
        </Command>
      </div>
    </div>
  );
}
