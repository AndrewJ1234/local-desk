// The http(s) link under a text position: [x](url), <url> or a bare url. Nothing else.
const FORMS = [
  /\[[^\]\n]*\]\((https?:\/\/[^)\s]*)\)/gi,
  /<(https?:\/\/[^>\s]*)>/gi,
  /https?:\/\/[^\s)>\]]+/gi,
];

export function webLinkAt(text: string, pos: number): string | null {
  for (const re of FORMS) {
    for (const m of text.matchAll(re)) {
      if (pos >= m.index && pos <= m.index + m[0].length) return m[1] ?? m[0];
    }
  }
  return null;
}
