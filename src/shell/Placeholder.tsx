import { Icon } from "./Icon";

const ICON = { journal: "mic", finance: "budget" } as const;

/** Centred empty state for a workspace that is not built yet. */
export function Placeholder(props: { icon: keyof typeof ICON; title: string; children: React.ReactNode }) {
  return (
    <div className="placeholder">
      <div className="placeholder-icon">
        <Icon name={ICON[props.icon]} size={22} />
      </div>
      <h2>{props.title}</h2>
      <p>{props.children}</p>
    </div>
  );
}
