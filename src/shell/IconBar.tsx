import type { SidebarPanel } from "./iconBarClick";

const ICONS: { panel: SidebarPanel; label: string; title: string; path: string }[] = [
  { panel: "files", label: "Files", title: "Files", path: "M3 6a1 1 0 0 1 1-1h5l2 2h9a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z" },
  { panel: "search", label: "Search", title: "Search (⌘P)", path: "M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM15.5 15.5L21 21" },
];

export function IconBar(props: { active: SidebarPanel | null; onClick: (panel: SidebarPanel) => void }) {
  return (
    <nav className="icon-bar" aria-label="Sidebar panels">
      {ICONS.map((i) => (
        <button
          key={i.panel}
          className={i.panel === props.active ? "icon-btn active" : "icon-btn"}
          aria-label={i.label}
          aria-pressed={i.panel === props.active}
          title={i.title}
          onClick={() => props.onClick(i.panel)}
        >
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d={i.path} />
          </svg>
        </button>
      ))}
    </nav>
  );
}
