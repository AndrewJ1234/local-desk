import { useEffect, useState } from "react";
import { on } from "../lib/events";
import { sceneFor } from "../theme/scenes";
import { activeBase, loadCustom, loadScene, loadTheme, resetCustom, setCustom, setScene, setTheme } from "../theme/theme";
import { THEMES, themeLabel, type Base8 } from "../theme/themes";

const FIELDS: [keyof Base8, string][] = [
  ["bg", "Background"], ["side", "Sidebar"], ["raised", "Raised"], ["text", "Text"],
  ["muted", "Muted"], ["accent", "Accent"], ["string", "String"], ["keyword", "Keyword"],
];

export function ThemeSection() {
  // The theme lives in localStorage; re-render on every change and read it fresh.
  const [, bump] = useState(0);
  useEffect(() => on("theme-changed", () => bump((n) => n + 1)), []);
  const [open, setOpen] = useState(false);

  const theme = loadTheme();
  const custom = loadCustom();
  const scene = loadScene();
  const colors = custom ?? activeBase();

  return (
    <div className="settings-group">
      <div className="settings-group-title">{themeLabel(theme, custom !== null)}</div>
      <div className="theme-grid">
        {THEMES.map((t) => {
          const art = sceneFor(t.id, true);
          const b = t.base;
          return (
            <button key={t.id} className={"theme-card" + (t.id === theme ? " is-active" : "")}
              aria-pressed={t.id === theme} onClick={() => setTheme(t.id)}>
              <span className="theme-thumb" style={{ background: b.bg }}>
                {art ? <img src={art} alt="" /> : (
                  <>
                    <span className="theme-thumb-side" style={{ background: b.side }} />
                    <span className="theme-thumb-main">
                      <i style={{ width: "70%", background: b.text }} />
                      <i style={{ width: "45%", background: b.muted }} />
                      <b style={{ background: b.accent }} />
                    </span>
                  </>
                )}
              </span>
              <span className="theme-card-name">{t.name}</span>
            </button>
          );
        })}
      </div>
      <div className="settings-row">
        <span><span className="settings-label">Scene art</span><span className="settings-hint">Small pixel scene in empty tabs</span></span>
        <input type="checkbox" checked={scene} onChange={() => setScene(!scene)} aria-label="Scene art" />
      </div>
      <div className="settings-row">
        <span><span className="settings-label">Colors</span><span className="settings-hint">Copies this theme to "Custom"</span></span>
        <button className="browser-pill" onClick={() => setOpen(!open)} aria-expanded={open}>Customize…</button>
      </div>
      {open && (
        <div className="theme-custom">
          {(theme === "dark" || theme === "pink") && (
            <span className="settings-hint">Customizing switches Dark and Pink to colors derived from these eight.</span>
          )}
          {FIELDS.map(([f, label]) => (
            <label key={f} className="theme-color">
              <input type="color" value={colors[f]} onChange={(e) => setCustom({ ...colors, [f]: e.target.value })} />
              {label}
              <code>{colors[f]}</code>
            </label>
          ))}
          <div className="theme-custom-foot">
            <span className="settings-hint">Saved as you go</span>
            <button className="browser-pill" onClick={resetCustom}>Reset</button>
          </div>
        </div>
      )}
    </div>
  );
}
