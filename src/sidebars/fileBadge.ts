// File-type badges for the Code tree: a short label plus a hue per family, so
// look-alike files (package.json vs tsconfig.json, README vs CLAUDE.md) differ.
export interface Badge {
  label: string;
  color: string;
}

const C = {
  blue: "#5a9cf0",
  yellow: "#e2c044",
  amber: "#d4a03c",
  red: "#e06c6c",
  orange: "#e0814e",
  clay: "#d97757",
  green: "#6cbf8a",
  lime: "#9cc65a",
  purple: "#b58cf0",
  teal: "#5bbcc4",
  slate: "#8fa3b8",
  faint: "var(--faint)",
};

const NAMES: Record<string, Badge> = {
  "package.json": { label: "{}", color: C.red },
  "claude.md": { label: "MD", color: C.clay },
  "agents.md": { label: "MD", color: C.clay },
  "readme.md": { label: "i", color: C.teal },
  "cargo.toml": { label: "RS", color: C.orange },
  "dockerfile": { label: "DK", color: C.blue },
  "makefile": { label: "MK", color: C.slate },
};

const EXTS: Record<string, Badge> = {
  ts: { label: "TS", color: C.blue },
  tsx: { label: "TSX", color: C.blue },
  js: { label: "JS", color: C.yellow },
  jsx: { label: "JSX", color: C.yellow },
  mjs: { label: "JS", color: C.yellow },
  cjs: { label: "JS", color: C.yellow },
  json: { label: "{}", color: C.amber },
  md: { label: "MD", color: C.slate },
  rs: { label: "RS", color: C.orange },
  toml: { label: "TM", color: C.slate },
  yaml: { label: "YM", color: C.purple },
  yml: { label: "YM", color: C.purple },
  html: { label: "<>", color: C.orange },
  css: { label: "#", color: C.purple },
  py: { label: "PY", color: C.blue },
  sh: { label: "$", color: C.lime },
  zsh: { label: "$", color: C.lime },
  sql: { label: "DB", color: C.teal },
  sqlite: { label: "DB", color: C.teal },
  svg: { label: "SVG", color: C.green },
  png: { label: "IMG", color: C.green },
  jpg: { label: "IMG", color: C.green },
  jpeg: { label: "IMG", color: C.green },
  gif: { label: "IMG", color: C.green },
  webp: { label: "IMG", color: C.green },
  ico: { label: "IMG", color: C.green },
  icns: { label: "IMG", color: C.green },
  pdf: { label: "PDF", color: C.red },
  lock: { label: "LK", color: C.faint },
};

const LOCK = /(^|[-.])lock(\.|$)/;

export function fileBadge(name: string): Badge {
  const lower = name.toLowerCase();
  if (NAMES[lower]) return NAMES[lower];
  if (LOCK.test(lower)) return EXTS.lock;
  if (lower.startsWith("tsconfig") && lower.endsWith(".json")) return { label: "{}", color: C.blue };
  if (lower.startsWith(".git")) return { label: "GIT", color: C.red };
  if (lower.startsWith(".env")) return { label: "ENV", color: C.yellow };
  const dot = lower.lastIndexOf(".");
  return (dot > 0 && EXTS[lower.slice(dot + 1)]) || { label: "·", color: C.faint };
}
