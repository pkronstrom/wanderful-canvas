/**
 * The parts that a long text falls into. Everything here follows from the text alone, so a number means the same part for
 * as long as the text has not changed, whoever asks and however much was read.
 */
export type Section = { number: number; title: string; from: number; to: number; /** In a conversation: the exchange it is. */ id?: string };

/** Even parts are about this long. In very long texts they are longer, so that there are not hundreds. */
const PART = 8_000;
const MOST_PARTS = 40;
/** Deeper headings are left out when there would be more sections than this. */
const MANY = 40;

/** The engine cuts what a tool gives at 2,000 lines or 50 KB, so a page stays below that, also with a few lines around it. */
export const PAGE = 30_000;
const PAGE_LINES = 1_500, PAGE_BYTES = 40_000;
/** Where the page that starts at `from` ends: never after `to`, and never inside a letter. */
export function pageEnd(text: string, from: number, to = text.length): number {
  let end = from;
  for (let lines = 0, bytes = 0; end < to && end - from < PAGE; ) {
    const char = text.codePointAt(end)!;
    bytes += char < 0x80 ? 1 : char < 0x800 ? 2 : char < 0x10000 ? 3 : 4;
    if (char === 10) lines++;
    if (lines > PAGE_LINES || bytes > PAGE_BYTES) break;
    end += char < 0x10000 ? 1 : 2;
  }
  return end;
}

/** Some letters take two places. A cut between them would leave half of one on each side. */
export const between = (text: string, at: number) => (at > 0 && at < text.length && /[\uD800-\uDBFF]/.test(text[at - 1]!) && /[\uDC00-\uDFFF]/.test(text[at]!) ? at - 1 : at);

export const oneLine = (text: string, length: number) => {
  // Not all of a long text, only what can end up in the line.
  const line = text.slice(0, length * 4 + 200).replace(/\s+/g, " ").trim();
  return line.length > length ? `${line.slice(0, between(line, length)).trimEnd()}…` : line;
};
export const count = (number: number) => number.toLocaleString("en-US");

type Heading = { level: number; title: string; from: number; /** Where its line ends. */ end: number };
function headingsOf(text: string): Heading[] {
  const found: Heading[] = [];
  let fence = "";
  for (let from = 0; from < text.length; ) {
    const next = text.indexOf("\n", from);
    const end = next < 0 ? text.length : next;
    const line = text.slice(from, Math.min(end, from + 400));
    const mark = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    // In code, a line that starts with # is a comment.
    if (fence) fence = mark?.startsWith(fence) ? "" : fence;
    else if (mark) fence = mark;
    else {
      const [, signs, title] = /^ {0,3}(#{1,6})[ \t]+(\S.*)$/.exec(line) ?? [];
      if (signs) found.push({ level: signs.length, title: oneLine(title!, 100), from, end });
    }
    from = end + 1;
  }
  return found;
}

/** Goes deeper into the headings as long as there are not too many. */
function chosenOf(headings: Heading[]): Heading[] {
  let chosen: Heading[] = [];
  for (let level = 1; level <= 6; level++) {
    const next = headings.filter((one) => one.level <= level);
    if (chosen.length >= 4 && next.length > MANY) break;
    chosen = next;
  }
  return chosen;
}

/** The best place to cut near `at`: between paragraphs, lines, sentences or words. */
function cutNear(text: string, at: number, reach: number): number {
  const before = text.slice(at - reach, at);
  for (const sign of ["\n\n", "\n", ". ", " "]) {
    const found = before.lastIndexOf(sign);
    if (found >= 0) return at - reach + found + sign.length;
  }
  return between(text, at);
}

const isPages = (headings: Heading[]) => headings.length > 1 && headings.slice(headings[0]!.title === "Page 1" ? 0 : 1).every((one, at) => one.level === 2 && one.title === `Page ${at + 1}`);

type Piece = Omit<Section, "number">;
/** The sections of a text: the pages of a PDF, what the headings say, and even parts where there are none or a section is long. */
export function sectionsOf(text: string): Section[] {
  const all = headingsOf(text);
  const pages = isPages(all);
  const headings = pages ? all : chosenOf(all);
  const words = (from: number, to: number) => oneLine(text.slice(from, Math.min(to, from + 400)), 60);
  // A title with nothing below it belongs to what follows. Then page 1 of a PDF is section 1.
  if (headings.length > 1 && !(pages && headings[0]!.title === "Page 1") && !text.slice(headings[0]!.end, headings[1]!.from).trim()) headings.splice(0, 2, { ...headings[1]!, from: headings[0]!.from });
  const pieces: Piece[] = headings.map(({ title, from, end }, at) => {
    const to = headings[at + 1]?.from ?? text.length;
    return { title: pages ? [title, words(end, to)].filter(Boolean).join(": ") : title, from, to };
  });
  const first = pieces[0]?.from ?? text.length;
  if (text.slice(0, first).trim()) pieces.unshift({ title: words(0, first), from: 0, to: first });
  else if (pieces[0]) pieces[0].from = 0;
  if (!pieces.length) return text.length ? [{ number: 1, title: "", from: 0, to: text.length }] : [];
  const size = Math.max(PART, Math.ceil(text.length / MOST_PARTS));
  const cut = pages ? pieces : pieces.flatMap((one) => evenly(text, one, size, !headings.length));
  return cut.map((one, at) => ({ number: at + 1, ...one }));
}

function evenly(text: string, { title, from, to }: Piece, size: number, bare: boolean): Piece[] {
  const parts = Math.round((to - from) / size);
  if (parts < 2) return [{ title, from, to }];
  const cuts = [from];
  for (let at = 1; at < parts; at++) cuts.push(cutNear(text, from + Math.floor(((to - from) * at) / parts), Math.floor(size / 8)));
  cuts.push(to);
  return cuts.slice(0, -1).map((start, at) => {
    const words = oneLine(text.slice(start, start + 400), 50);
    return { title: bare ? words : `${title} (part ${at + 1} of ${parts})${at ? `: ${words}` : ""}`, from: start, to: cuts[at + 1]! };
  });
}

/** Numbers as "1-3, 7". */
export function numbersOf(numbers: readonly number[], most = 12): string {
  const runs: [number, number][] = [];
  for (const one of numbers) {
    const last = runs.at(-1);
    if (last && last[1] === one - 1) last[1] = one;
    else runs.push([one, one]);
  }
  const some = runs.slice(0, most).map(([from, to]) => (from === to ? `${from}` : `${from}-${to}`));
  return `${some.join(", ")}${runs.length > most ? ` and ${runs.slice(most).reduce((sum, [from, to]) => sum + to - from + 1, 0)} more` : ""}`;
}

/** Number, name and length of every section, in at most about `most` characters. Names get shorter first, then neighbours share a line. */
export function outlineOf(sections: readonly Section[], most: number): string {
  const lines = (width: number, together: number) => {
    const found: string[] = [];
    for (let at = 0; at < sections.length; at += together) {
      const group = sections.slice(at, at + together);
      const [first, last] = [group[0]!, group.at(-1)!];
      found.push(`${first === last ? first.number : `${first.number}-${last.number}`}${width ? ` ${oneLine(first.title, width)}${first === last ? "" : " and on"}` : ""} (${count(last.to - first.from)})`);
    }
    return found.join("\n");
  };
  // A line has at least 6 characters, so for thousands of sections most ways need not be tried.
  const least = Math.ceil((sections.length * 6) / most);
  for (const width of least > 1 ? [] : [80, 50, 30]) {
    const text = lines(width, 1);
    if (text.length <= most) return text;
  }
  for (let together = Math.max(2, least); together < sections.length; together = Math.ceil(together * 1.1)) {
    const text = lines(40, together);
    if (text.length <= most) return text;
  }
  return lines(0, sections.length || 1);
}
