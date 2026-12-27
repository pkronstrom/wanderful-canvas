// Everything here is about words from outside: anybody can write a comment, and it must not look like something that this plugin says.

export const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();
/** One line that is not taken for Markdown. */
export const plain = (text: string, most = 300) => oneLine(visible(text)).slice(0, most).replace(/([\\`*_[\]<>#|~])/g, "\\$1");
/** Only one kind of line end, and no signs that cannot be seen or that turn the text around. */
export const visible = (text: string) => text.replace(/\r\n?|[\u2028\u2029\u0085\v\f]/g, "\n").replace(/[\u0000-\u0008\u000e-\u001f\u007f\u200b\u200e\u200f\u202a-\u202e\u2060\u2066-\u2069\ufeff]/g, "");

/** Notes in the text that are not shown, blocks of code, and code in a line. An open one goes on to the end, as on GitHub. */
const APART = /<!--[\s\S]*?(?:-->|(?![\s\S]))|^[ \t>]*(`{3,}|~{3,})[^\n]*(?:\n[\s\S]*?(?:^[ \t>]*\1[`~]*[ \t]*$|(?![\s\S]))|(?![\s\S]))|`[^`\n]+`/gm;

/** Markdown from a comment without what only a browser needs. Code stays as it is. */
export function clean(text: string): string {
  const all = visible(text);
  let made = "", from = 0;
  for (const one of all.matchAll(APART)) {
    made += prose(all.slice(from, one.index)) + (one[0].startsWith("<!--") ? "" : one[0]);
    from = one.index + one[0].length;
  }
  return (made + prose(all.slice(from))).replace(/\n{3,}/g, "\n\n").trim();
}
/** Small signs in the head of a README, such as the state of a build. As words they are only noise. */
const badge = (address: string) => /^https?:\/\/(?:[\w-]+\.)*(?:shields\.io|badgen\.net|badge\.fury\.io|codecov\.io|coveralls\.io|travis-ci\.(?:org|com)|percy\.io)\/|\/(?:badge|status)\.svg(?:[\s?#]|$)/i.test(address);
const prose = (text: string) => text
  .replace(/\[!\[[^\]\n]{0,300}\]\(([^)\n]{0,2000})\)\]\([^)\n]{0,2000}\)/g, (all, address: string) => (badge(address) ? "" : all))
  .replace(/!\[[^\]\n]{0,300}\]\(([^)\n]{0,2000})\)/g, (all, address: string) => (badge(address) ? "" : all))
  .replace(/<a\s[^<>]{0,500}?href="(https?:[^"\s<>]{1,2000})"[^<>]{0,500}>([^<>]{0,500})<\/a>/gi, "[$2]($1)")
  .replace(/!\[([^\]\n]{0,300})\]\([^)\n]{0,2000}\)/g, (_, about: string) => picture(about))
  .replace(/<img\b[^<>]{0,3000}>/gi, (tag) => picture(/\balt="([^"]*)"/i.exec(tag)?.[1]))
  .replace(/<br\s*\/?>/gi, "\n")
  .replace(/<\/?[a-z][a-z0-9-]*(?:\s[^<>]{0,3000})?\/?>/gi, "")
  .replace(/<(?=[a-z/!?])(?!https?:)/gi, "\\<")
  // Who sent the reader there says nothing about the page.
  .replace(/([?&])((?:utm_\w+=[^\s&#)\]>"']*&?)+)/g, (_, sign: string, gone: string) => (gone.endsWith("&") ? sign : ""));
const picture = (about = "") => (oneLine(about) ? `[picture: ${oneLine(about).replace(/[[\]]/g, "")}]` : "[picture]");

/**
 * Words of somebody else, as a quote. With a sign before each line, no heading, open block of code or HTML in it reaches what comes after.
 * `where`: where the rest is, when it was too long.
 */
export function quote(text: string, most: number, where: string): string {
  const all = clean(text);
  if (!all) return "(Empty.)";
  const said = all.slice(0, most).split("\n").map((line) => (line ? `> ${line}` : ">")).join("\n");
  return all.length > most ? `${said}\n\n(Cut here. ${all.length - most} more characters are at ${where})` : said;
}
