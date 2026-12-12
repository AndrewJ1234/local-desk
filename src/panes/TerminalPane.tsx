import { useEffect, useRef } from "react";
import type { IDockviewPanelProps } from "dockview-react";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import "@xterm/xterm/css/xterm.css";
import * as api from "../lib/api";
import { idGate } from "../lib/idGate";
import { spawnedTerminalParams, terminalTitle, type PaneParams } from "../shell/panes";
import { on } from "../lib/events";
import { activeBase, loadCustom, loadTheme } from "../theme/theme";
import { tabColor, withTabColor } from "../code/tabColor";
import { terminalKeyText } from "./terminalKeys";
import { clearPendingRun, registerRunTab, unregisterRunTab } from "../code/run";
import { terminalTheme } from "./terminalTheme";
import { loadPrefs } from "../settings/prefs";

type TerminalParams = Extract<PaneParams, { kind: "terminal" }>;

const xtermTheme = () => terminalTheme(loadTheme(), loadCustom(), activeBase());

export function TerminalPane(props: IDockviewPanelProps<TerminalParams>) {
  const host = useRef<HTMLDivElement | null>(null);
  const params = props.params;
  // The tab color can change after spawn (tab menu); paint() reads it from here.
  const own = useRef(params.color);
  own.current = params.color;
  const paintRef = useRef(() => {});

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const term = new Terminal({
      fontFamily: 'ui-monospace, Menlo, monospace',
      fontSize: loadPrefs().codeFont,
      fontWeightBold: "600",
      lineHeight: 1.15,
      cursorBlink: true,
      allowProposedApi: true,
      theme: xtermTheme(),
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(el);
    fit.fit();

    let id: number | undefined;
    term.attachCustomKeyEventHandler((e) => {
      const text = e.type === "keydown" ? terminalKeyText(e) : null;
      if (text === null) return true;
      e.preventDefault();
      if (id !== undefined) void api.termWrite(id, text);
      return false;
    });
    let cancelled = false;
    const offs: Array<() => void> = [];

    const track = (off: () => void) => (cancelled ? off() : offs.push(off));
    // Cursor and selection in the tab's color: its own, else the project's (CSS var on the dock).
    const paint = () => {
      const project = getComputedStyle(el).getPropertyValue("--project-color").trim();
      term.options.theme = withTabColor(xtermTheme(), tabColor(own.current, project));
    };
    paintRef.current = paint;
    paint();
    track(on("theme-changed", paint));
    track(on("project-color-changed", paint));
    track(on("prefs-changed", () => {
      term.options.fontSize = loadPrefs().codeFont;
      fit.fit();
    }));
    // A tab that becomes active (a click, ⌃` showing it) takes the keys.
    const activeSub = props.api.onDidActiveChange((e) => e.isActive && term.focus());
    track(() => activeSub.dispose());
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
        el.dataset.termId = String(info.id); // dictation sends text to this terminal
        props.api.setTitle(terminalTitle(params.title, info.cwd));
        props.api.updateParameters(spawnedTerminalParams(params, info.cwd));
        output.open(info.id, (data) => term.write(data));
        if (params.runKey) registerRunTab(params.runKey, info.id);
        exit.open(info.id, () => {
          if (params.runKey) unregisterRunTab(params.runKey, info.id);
          term.write("\r\n[process exited]\r\n");
        });
        term.onData((data) => void api.termWrite(info.id, data));
        if (params.run) void api.termWrite(info.id, params.run + "\r");
        term.focus();
      } catch (e) {
        if (params.runKey) clearPendingRun(params.runKey);
        term.write(`\r\n[failed to start terminal: ${String(e)}]\r\n`);
      }
    })();

    const onResize = () => {
      if (el.clientWidth === 0 || el.clientHeight === 0) return; // not rendered: fitting would shrink the terminal
      fit.fit();
      if (id !== undefined) void api.termResize(id, term.cols, term.rows);
    };
    const ro = new ResizeObserver(onResize);
    ro.observe(el);

    return () => {
      cancelled = true;
      if (params.runKey) clearPendingRun(params.runKey);
      ro.disconnect();
      for (const off of offs) off();
      if (id !== undefined) {
        if (params.runKey) unregisterRunTab(params.runKey, id);
        void api.termKill(id);
      }
      term.dispose();
    };
    // Spawn once per panel; cwd is persisted back into params on spawn.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => paintRef.current(), [params.color]);

  return <div className="terminal-host" ref={host} />;
}
