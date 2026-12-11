import { useEffect, useState } from "react";
import { Command } from "cmdk";
import { COMMANDS, type CommandInput } from "./commands";
import { browserStore } from "../browser/store";
import { openInBrowser } from "../browser/open";
import { HIDDEN, paletteScore } from "./score";
import { shell } from "../shell/actions";
import { projectName } from "../code/projects";
import { openTabs, showTab as showPaneTab, type OpenTab } from "../shell/panes";
import { tabHints } from "../code/tabOrder";
import { APP_ACTIONS, keyLabel, runAppAction } from "../shell/appActions";

const PALETTE_ACTIONS = APP_ACTIONS.filter((a) => !a.same_as && a.id !== "palette");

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

  const { list: projects, active: activeProject } = shell.projects();
  const entries = browserStore.entries();
  const tabs = openTabs();
  const hints = tabHints(tabs.flatMap((t) => (t.path ? [t.path] : [])));
  // Folder hint for files; project name for terminals and for files in another project.
  const tabHint = (t: OpenTab) => {
    const other = t.project && (t.project !== activeProject || !t.path) ? projectName(t.project) : "";
    return [other, t.path ? hints.get(t.path) : ""].filter(Boolean).join(" · ");
  };
  const goToTab = async (t: OpenTab) => {
    if (t.project && t.project !== activeProject) await shell.switchProject(t.project);
    shell.switchWorkspace(t.ws);
    showPaneTab(t);
  };
  const showTab = (id: number) => {
    shell.switchWorkspace("browser");
    requestAnimationFrame(() => browserStore.show(id));
  };
  const group = (kind: "tab" | "page", heading: string) => {
    const list = entries.filter((e) => e.kind === kind);
    return (
      list.length > 0 && (
        <Command.Group heading={heading}>
          {list.map((e) => (
            <Command.Item
              key={`${kind}-${e.id}`}
              value={`${e.text}${HIDDEN}${kind}${e.id}`}
              onSelect={() => {
                props.onClose();
                if (kind === "tab") showTab(e.id);
                else openInBrowser(e.url);
              }}
            >
              {e.text}
            </Command.Item>
          ))}
        </Command.Group>
      )
    );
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
          <Command label="Command palette" filter={paletteScore}>
            <Command.Input autoFocus placeholder="Type a command…" />
            <Command.List>
              <Command.Empty>No matching commands</Command.Empty>
              <Command.Group heading="Commands">
                {PALETTE_ACTIONS.map((a) => (
                  <Command.Item
                    key={a.id}
                    value={a.label}
                    onSelect={() => {
                      props.onClose();
                      runAppAction(a.id);
                    }}
                  >
                    <span className="action-row">
                      {a.label}
                      <kbd>{keyLabel(a.key)}</kbd>
                    </span>
                  </Command.Item>
                ))}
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
              {tabs.length > 0 && (
                <Command.Group heading="Open tabs">
                  {tabs.map((t) => (
                    <Command.Item
                      key={`${t.ws}-${t.project ?? ""}-${t.id}`}
                      value={`${t.title}${HIDDEN}${t.ws}${t.project ?? ""}${t.path ?? " terminal"}`}
                      onSelect={() => {
                        props.onClose();
                        void goToTab(t);
                      }}
                    >
                      <span className="file-row">
                        <span className="file-name">{t.title}</span>
                        <span className="file-dir">&nbsp;{tabHint(t)}</span>
                      </span>
                    </Command.Item>
                  ))}
                </Command.Group>
              )}
              {projects.length > 1 && (
                <Command.Group heading="Projects">
                  {projects
                    .filter((p) => p.path !== activeProject)
                    .map((p) => (
                      <Command.Item
                        key={p.path}
                        value={`Switch to project ${projectName(p.path)}${HIDDEN}${p.path}`}
                        onSelect={() => {
                          props.onClose();
                          void shell.switchProject(p.path);
                        }}
                      >
                        Switch to project {projectName(p.path)}
                      </Command.Item>
                    ))}
                </Command.Group>
              )}
              {group("tab", "Tabs")}
              {group("page", "Saved pages")}
            </Command.List>
          </Command>
        )}
      </div>
    </div>
  );
}
