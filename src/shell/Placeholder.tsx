// SF-Symbols-style line icons: a microphone for Journal, a chart for Finance.
const ICONS = {
  journal: "M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5 11a7 7 0 0 0 14 0M12 18v3",
  finance: "M4 20h16M7 16v-4M12 16V8M17 16v-7",
};

/** Centred empty state for a workspace that is not built yet. */
export function Placeholder(props: { icon: keyof typeof ICONS; title: string; children: React.ReactNode }) {
  return (
    <div className="placeholder">
      <div className="placeholder-icon">
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d={ICONS[props.icon]} />
        </svg>
      </div>
      <h2>{props.title}</h2>
      <p>{props.children}</p>
    </div>
  );
}
