import { useEffect, useRef } from "react";
import type { IDockviewPanelProps } from "dockview-react";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import "@xterm/xterm/css/xterm.css";
import * as api from "../lib/api";
import { idGate } from "../lib/idGate";
import { basename, type PaneParams } from "../shell/panes";

type TerminalParams = Extract<PaneParams, { kind: "terminal" }>;

/** Warm palette; mirrors the :root tokens in styles.css (xterm needs literal colours). */
const THEME = {
  background: "#1a1917",
  foreground: "#e8e1d4",
  cursor: "#e2a755",
  cursorAccent: "#1a1917",
  selectionBackground: "#e2a75542",
  black: "#45403a",
  red: "#d9776a",
  green: "#a3b66f",
  yellow: "#e2a755",
  blue: "#7f9fb8",
  magenta: "#c08ba0",
  cyan: "#84b3a6",
  white: "#d6cfc2",
  brightBlack: "#7a7266",
  brightRed: "#eb9183",
  brightGreen: "#bccb8a",
  brightYellow: "#f0c27a",
  brightBlue: "#9fbad0",
  brightMagenta: "#d6a6bb",
  brightCyan: "#a2cbbf",
  brightWhite: "#f2ece1",
};

export function TerminalPane(props: IDockviewPanelProps<TerminalParams>) {
  const host = useRef<HTMLDivElement | null>(null);
  const params = props.params;

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const term = new Terminal({
      fontFamily: '"IBM Plex Mono", Menlo, monospace',
      fontSize: 13,
      fontWeightBold: "600",
      lineHeight: 1.15,
      cursorBlink: true,
      allowProposedApi: true,
      theme: THEME,
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(el);
    fit.fit();

    let id: number | undefined;
    let cancelled = false;
    const offs: Array<() => void> = [];

    const track = (off: () => void) => (cancelled ? off() : offs.push(off));
    // Listen before spawning: the shell can print before termSpawn returns its id.
    const output = idGate<string>();
    const exit = idGate<null>();

    void (async () => {
      try {
        track(await api.onTermOutput((tid, data) => output.push(tid, data)));
        track(await api.onTermExit((tid) => exit.push(tid, null)));
        if (cancelled) return;
        const info = await api.termSpawn(term.cols, term.rows, params.cwd);
        if (cancelled) {
          void api.termKill(info.id);
          return;
        }
        id = info.id;
        props.api.setTitle(basename(info.cwd));
        props.api.updateParameters({ kind: "terminal", cwd: info.cwd });
        output.open(info.id, (data) => term.write(data));
        exit.open(info.id, () => term.write("\r\n[process exited]\r\n"));
        term.onData((data) => void api.termWrite(info.id, data));
        term.focus();
      } catch (e) {
        term.write(`\r\n[failed to start terminal: ${String(e)}]\r\n`);
      }
    })();

    const onResize = () => {
      fit.fit();
      if (id !== undefined) void api.termResize(id, term.cols, term.rows);
    };
    const ro = new ResizeObserver(onResize);
    ro.observe(el);

    return () => {
      cancelled = true;
      ro.disconnect();
      for (const off of offs) off();
      if (id !== undefined) void api.termKill(id);
      term.dispose();
    };
    // Spawn once per panel; cwd is persisted back into params on spawn.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return <div className="terminal-host" ref={host} />;
}
