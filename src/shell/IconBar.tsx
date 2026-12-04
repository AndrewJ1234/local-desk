import type { SidebarPanel } from "./iconBarClick";

// Small panel toggles in the status bar (Zed style): grey, the open panel tinted, the key in the tooltip.
const ICONS: { panel: SidebarPanel; label: string; title: string; path: string }[] = [
  { panel: "files", label: "Files", title: "Files (⌘⇧E)", path: "M3 6a1 1 0 0 1 1-1h5l2 2h9a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z" },
  { panel: "search", label: "Search", title: "Search (⌘⇧F)", path: "M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM15.5 15.5L21 21" },
  { panel: "git", label: "Git", title: "Git (⌃⇧G)", path: "M6 3v12M18 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM18 9a9 9 0 0 1-9 9" },
];

export function IconBar(props: { panels: SidebarPanel[]; active: SidebarPanel | null; onClick: (panel: SidebarPanel) => void }) {
  return (
    <nav className="icon-bar" aria-label="Sidebar panels">
      {ICONS.filter((i) => props.panels.includes(i.panel)).map((i) => (
        <button
          key={i.panel}
          className={i.panel === props.active ? "icon-btn active" : "icon-btn"}
          aria-label={i.label}
          aria-pressed={i.panel === props.active}
          title={i.title}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => props.onClick(i.panel)}
        >
          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d={i.path} />
          </svg>
        </button>
      ))}
    </nav>
  );
}
