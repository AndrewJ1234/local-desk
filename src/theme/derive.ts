import type { Base8 } from "./themes";

const rgb = (h: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
const hex = (c: number[]) => "#" + c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");
const lin = (v: number) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const lum = (h: string) => {
  const [r, g, b] = rgb(h);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
};

export const isLight = (h: string) => lum(h) > 0.5;

export function contrast(a: string, b: string): number {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** t=0 gives a, t=1 gives b. */
export function mix(a: string, b: string, t: number): string {
  const [x, y] = [rgb(a), rgb(b)];
  return hex(x.map((v, i) => v + (y[i] - v) * t));
}

/** Mix c toward `toward` (then black/white, if text itself is too weak) in 5% steps until it reaches 4.5:1 on `on`. */
function readable(c: string, toward: string, on: string): string {
  const end = isLight(on) ? "#000000" : "#ffffff";
  for (let i = 0; i < 80 && contrast(c, on) < 4.5; i++) c = mix(c, i < 30 ? toward : end, 0.05);
  return c;
}

const trip = (h: string) => rgb(h).join(", ");
const rgba = (h: string, a: number) => `rgba(${trip(h)}, ${a})`;

// Fixed D = styles.css :root; Fixed L = pink.css (light).
const FIXED_D = {
  "--danger-bg": "rgba(255, 69, 58, 0.14)",
  "--danger-border": "rgba(255, 69, 58, 0.35)",
  "--danger-text": "#ff8a80",
  "--git-mod": "#e2b93b",
  "--git-new": "#73c991",
  "--git-del": "#f27b72",
  "--warn-bg": "rgba(255, 214, 10, 0.1)",
  "--warn-border": "rgba(255, 214, 10, 0.3)",
  "--warn-text": "#ffd60a",
  "--ok": "#32d74b",
  "--caution": "#ff9f0a",
  "--syn-number": "#d0bf69",
  "--syn-meta": "#fd8f3f",
  "--syn-type": "#5dd8ff",
  "--syn-def": "#41a1c0",
  "--syn-fn": "#67b7a4",
  "--syn-comment": "#7f8c98",
  "--syn-invalid": "#ff453a",
};
const FIXED_L: typeof FIXED_D = {
  "--danger-bg": "rgba(205, 49, 49, 0.1)",
  "--danger-border": "rgba(205, 49, 49, 0.3)",
  "--danger-text": "#c4262e",
  "--git-mod": "#8a6100",
  "--git-new": "#217a45",
  "--git-del": "#c4262e",
  "--warn-bg": "rgba(255, 200, 0, 0.15)",
  "--warn-border": "rgba(200, 150, 0, 0.4)",
  "--warn-text": "#7a5500",
  "--ok": "#1f9d3a",
  "--caution": "#c77400",
  "--syn-number": "#098658",
  "--syn-meta": "#811f3f",
  "--syn-type": "#267f99",
  "--syn-def": "#001080",
  "--syn-fn": "#795e26",
  "--syn-comment": "#008000",
  "--syn-invalid": "#cd3131",
};

/** Key order mirrors the styles.css :root block (a test enforces it). */
export function deriveTokens(b: Base8, second: string): Record<string, string> {
  const L = isLight(b.bg);
  const f = L ? FIXED_L : FIXED_D;
  return {
    "--bg": b.bg,
    "--sidebar": b.side,
    "--chrome": mix(b.side, b.raised, 0.35),
    "--raised": b.raised,
    "--popover": b.raised,
    "--second": second,
    "--tint": L ? "0, 0, 0" : "255, 255, 255",
    "--glass": trip(b.raised),
    "--hover": "rgba(var(--tint), 0.06)",
    "--pressed": "rgba(var(--tint), 0.1)",
    "--border": `rgba(var(--tint), ${L ? 0.1 : 0.08})`,
    "--border-strong": `rgba(var(--tint), ${L ? 0.18 : 0.16})`,
    "--titlebar-line": L ? mix(b.side, b.text, 0.12) : "#000000",
    "--text": b.text,
    "--muted": readable(b.muted, b.text, b.side),
    "--faint": readable(mix(b.muted, b.bg, 0.25), b.text, b.side),
    "--accent": b.accent,
    "--accent-hover": mix(b.accent, L ? "#000000" : "#ffffff", 0.2),
    "--accent-soft": rgba(b.accent, 0.2),
    "--accent-line": rgba(b.accent, 0.6),
    "--on-accent": contrast("#ffffff", b.accent) >= 3 ? "#ffffff" : "#1d1d1f",
    "--selection": rgba(b.accent, L ? 0.25 : 0.38),
    "--danger-bg": f["--danger-bg"],
    "--danger-border": f["--danger-border"],
    "--danger-text": f["--danger-text"],
    "--git-mod": f["--git-mod"],
    "--git-new": f["--git-new"],
    "--git-del": f["--git-del"],
    "--warn-bg": f["--warn-bg"],
    "--warn-border": f["--warn-border"],
    "--warn-text": f["--warn-text"],
    "--ok": f["--ok"],
    "--caution": f["--caution"],
    "--code-text": b.text,
    "--line-number": mix(b.muted, b.bg, 0.35),
    "--link": b.accent,
    "--tag": b.keyword,
    "--syn-keyword": b.keyword,
    "--syn-number": f["--syn-number"],
    "--syn-string": b.string,
    "--syn-meta": f["--syn-meta"],
    "--syn-type": f["--syn-type"],
    "--syn-def": f["--syn-def"],
    "--syn-fn": f["--syn-fn"],
    "--syn-comment": f["--syn-comment"],
    "--syn-invalid": f["--syn-invalid"],
  };
}
