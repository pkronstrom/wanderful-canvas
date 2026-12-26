/** Words as they stand in XML, where some signs are not allowed at all. */
export const safe = (text: string) => text.toWellFormed().replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** The first words of some Markdown, without its signs. */
export const plain = (text: string) => text.slice(0, 3000).replace(/^---\n[^]*?\n---\n/, "").replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/^\s*(```.*|[#>]+\s|[-*+]\s|\d+\.\s)/gm, "").replace(/\*\*|__|`/g, "").replace(/\*(\S[^*\n]*)\*/g, "$1").replace(/\s+/g, " ").trim();

/** All of some Markdown as plain words, line by line. */
export const readable = (text: string) => text.toWellFormed().replace(/\r\n?/g, "\n").replace(/^---\n[^]*?\n---\n/, "").replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/^```.*$/gm, "").replace(/^([ \t]*)[-*+][ \t]/gm, "$1• ").replace(/^[ \t]*(#+|>)[ \t]/gm, "").replace(/\*\*|__|`/g, "").replace(/\*(\S[^*\n]*)\*/g, "$1").replace(/\t/g, "  ").replace(/\n{3,}/g, "\n\n").trim();

/** What a reader sees as one sign, such as an emoji of several parts. More or less: Intl.Segmenter does not work in a sealed process. */
const signsOf = (text: string): string[] => text.match(/\p{RI}{2}|.(?:[\p{M}\p{Emoji_Modifier}]|\u200d.)*/gsu) ?? [];
/** How wide a sign is, as a part of the size of the letters. Nothing here can measure a font, so it is rather too much than too little. */
const wide = (sign: string) => (sign.codePointAt(0)! >= 0x1100 && !/^[\u2000-\u206f]/.test(sign) ? 1.1 : /^[\sijltfrI.,:;'|!()[\]]/.test(sign) ? 0.36 : /^[mwMW@%…]/.test(sign) ? 0.95 : /^\p{Lu}/u.test(sign) ? 0.72 : 0.58);
export const widthOf = (text: string, size: number) => signsOf(text).reduce((sum, sign) => sum + wide(sign), 0) * size;

/** The start of a text in at most `most` lines, with … where it was cut. */
export function linesOf(text: string, width: number, size: number, most: number): string[] {
  const room = width / size;
  const lines: string[] = [];
  let [line, used] = ["", 0];
  const next = () => { lines.push(line.trimEnd()); [line, used] = ["", 0]; };
  for (const word of text.split(" ").filter(Boolean)) {
    const needs = widthOf(word, 1);
    if (line && used + needs > room) next();
    // A word that is longer than a line goes on in the next one.
    for (const sign of signsOf(word)) {
      if (line && used + wide(sign) > room) next();
      [line, used] = [line + sign, used + wide(sign)];
      if (lines.length > most) break;
    }
    if (lines.length > most) break;
    [line, used] = [`${line} `, used + wide(" ")];
  }
  if (line.trim()) next();
  if (lines.length <= most) return lines;
  if (most < 1) return [];
  const last = signsOf(lines[most - 1]!);
  while (last.length && widthOf(last.join(""), 1) + wide("…") > room) last.pop();
  return [...lines.slice(0, most - 1), `${last.join("").trimEnd()}…`];
}

export const isWeb = (address: string) => /^https?:\/\//i.test(address);
const cut = (text: string, most: number) => (text.length > most ? `${text.slice(0, most)}…` : text);
/** What there is to read in a box. Notes and conversations whole, a file with plain words nearly so, and of all else, such as a page behind a link or a PDF, how it begins. */
export function bodyOf({ kind, title, text = "", mime = "", path = "" }: import("../../../src/plugin-api.ts").BoardBox): string {
  const [first = "", ...rest] = text.trim().split("\n");
  // Its first line is often the title.
  const words = first.replace(/^#+\s*/, "").trim() === title.trim() ? rest.join("\n").trim() : text.trim();
  if (kind === "note" || kind === "conversation") return words;
  return cut(words, /^text\/|json|xml|yaml/.test(mime) || /\.(csv|tsv|txt|json|ya?ml|toml)$/i.test(path) ? 20_000 : 600);
}
