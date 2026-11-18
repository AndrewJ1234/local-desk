// The http(s) link under a text position: [x](url), <url> or a bare url. Nothing else.
// A url may hold one level of balanced parentheses, e.g. wikipedia pages.
const URL_PART = String.raw`https?:\/\/(?:[^()\s]|\([^()\s]*\))*`;
const FORMS = [
  new RegExp(String.raw`\[[^\]\n]*\]\((${URL_PART})(?:\s+"[^"\n]*")?\)`, "gi"),
  /<(https?:\/\/[^>\s]*)>/gi,
  /https?:\/\/[^\s)>\]]+/gi,
];

/** pos is the index of the clicked character, as in editorLinks.ts. */
export function webLinkAt(text: string, pos: number): string | null {
  for (const re of FORMS) {
    for (const m of text.matchAll(re)) {
      // Bare urls do not end in sentence punctuation.
      const url = re === FORMS[2] ? m[0].replace(/[.,;:!?]+$/, "") : (m[1] ?? m[0]);
      const end = m.index + (re === FORMS[2] ? url.length : m[0].length);
      if (pos >= m.index && pos < end) return url;
    }
  }
  return null;
}
