const WORDS_PER_MINUTE = 230;

/** Words a reader sees in a Markdown note, and the minutes to read them. */
export function wordStats(markdown: string): { words: number; minutes: number } {
  const text = markdown
    .replace(/^---\r?\n[\s\S]*?\r?\n---[ \t]*(\r?\n|$)/, "") // frontmatter
    .replace(/^[ \t]*(```|~~~).*$/gm, "") // code fence lines (the code inside is still read)
    .replace(/^[ \t]{0,3}#{1,6}[ \t]+/gm, "") // heading
    .replace(/^[ \t]*>+[ \t]?/gm, "") // quote
    .replace(/^[ \t]*(?:[-*+]|\d+[.)])[ \t]+(?:\[[ xX]\][ \t]+)?/gm, "") // list marker, checkbox
    .replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, "$1") // wiki link: alias or name
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1") // link/image: keep text
    .replace(/[*~`]+/g, "") // emphasis, code ticks
    .replace(/(^|\s)_+|_+(?=\s|$)/g, "$1"); // _emphasis_ but not snake_case
  // Tokens with no letter or digit (rules, stray punctuation) are not words.
  const words = text.split(/\s+/).filter((t) => /[\p{L}\p{N}]/u.test(t)).length;
  return { words, minutes: words === 0 ? 0 : Math.max(1, Math.ceil(words / WORDS_PER_MINUTE)) };
}
