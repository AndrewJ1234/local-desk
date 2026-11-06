import { useEffect, useState } from "react";
import { Command } from "cmdk";
import { COMMANDS, type CommandInput } from "./commands";

interface Asking {
  label: string;
  input: CommandInput;
  value: string;
}

export function Palette(props: { open: boolean; onClose: () => void }) {
  const [asking, setAsking] = useState<Asking | null>(null);

  useEffect(() => {
    if (!props.open) {
      setAsking(null);
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") props.onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [props.open, props.onClose]);

  if (!props.open) return null;

  const ask = (label: string, input: CommandInput) => {
    setAsking({ label, input, value: "" });
    void input
      .initial?.()
      // Only pre-fill if the owner has not started typing.
      .then((v) => setAsking((a) => (a?.input === input && a.value === "" ? { ...a, value: v } : a)))
      .catch(() => {});
  };

  return (
    <div className="palette-backdrop" onClick={props.onClose}>
      <div className="palette" onClick={(e) => e.stopPropagation()}>
        {asking ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const value = asking.value.trim();
              if (!value) return;
              props.onClose();
              void asking.input.submit(value);
            }}
          >
            {/* cmdk-* attributes reuse the palette's existing styles. */}
            <input
              cmdk-input=""
              autoFocus
              aria-label={asking.label}
              placeholder={asking.input.placeholder}
              value={asking.value}
              onChange={(e) => setAsking({ ...asking, value: e.target.value })}
            />
            <div cmdk-group-heading="">{asking.label} · Enter confirms · Esc cancels</div>
          </form>
        ) : (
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
                      if (c.input) {
                        ask(c.label, c.input);
                        return;
                      }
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
        )}
      </div>
    </div>
  );
}
