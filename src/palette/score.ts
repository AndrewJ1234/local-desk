/** Hidden separator: the palette item value is `<text>⁣<unique id>`; only the text is matched. */
export const HIDDEN = "⁣";

/** cmdk filter: 1 when the text contains the search, 0.5 when its letters appear in order, else 0. */
export function paletteScore(value: string, search: string): number {
  const text = value.split(HIDDEN)[0].toLowerCase();
  const q = search.trim().toLowerCase();
  if (!q) return 1;
  if (text.includes(q)) return 1;
  let i = 0;
  for (const ch of text) if (ch === q[i] && ++i === q.length) return 0.5;
  return 0;
}
