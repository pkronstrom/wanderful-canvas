import type { Board, BoardArea, BoardBox, Text } from "../../../src/plugin-api.ts";
import { STRONG } from "./colours.ts";
import { linesOf, plain, safe } from "./text.ts";

const MARGIN = 24;
/** Its own ground, so it can be read on any page. In the dark colours where the device is dark. */
export const COLOURS = `
:root{--sea:#edf5f0;--paper:#fff;--ink:#172c25;--deep:#007453;--mut:#475e56;--line:#a9c2b5;--soft:#e0ece5}
@media (prefers-color-scheme:dark){:root{--sea:#101e19;--paper:#1b3028;--ink:#e1f5ea;--deep:#66e3af;--mut:#adc6b9;--line:#4c7060;--soft:#182a23}}`;
const STYLE = `${COLOURS}
text{font-family:system-ui,-apple-system,"Segoe UI",sans-serif;fill:var(--ink)}
.sea{fill:var(--sea)}.frame{fill:var(--soft);stroke:var(--line)}.frame-title,.words{fill:var(--mut)}.title,.frame-title{font-weight:600}
.box{fill:var(--paper);stroke:var(--line)}.talk{stroke:var(--deep);stroke-width:2}
.edge{fill:none;stroke:var(--mut);stroke-width:1.5}.given{stroke-dasharray:5 4}.tip{fill:var(--mut)}
.said{fill:var(--ink);text-anchor:middle;stroke:var(--sea);stroke-width:4;paint-order:stroke}`;

export const n = (value: number) => String(Math.round(value));
/** The colour of a box, along its top. */
export const stripOf = ({ colour, w }: BoardBox) => (colour ? `<rect x="1" y="1" width="${n(w - 2)}" height="4" rx="2" fill="${STRONG[colour]}"/>` : "");

/** A web address by its site. */
const siteOf = (address: string) => { try { return new URL(address).hostname.replace(/^www\./, ""); } catch { return ""; } };

/** What stands under the title: the first words, without the title once more. */
function wordsOf({ title, text, address, closed }: BoardBox): string {
  if (closed) return "";
  const words = plain(text ?? "");
  return (words.startsWith(title) ? words.slice(title.length).trim() : words) || siteOf(address ?? "");
}

export const textAt = (kind: string, x: number, y: number, size: number, line: string) => `<text class="${kind}" x="${n(x)}" y="${n(y)}" font-size="${n(size)}">${safe(line)}</text>`;

/** `most`: how large the letters of its title may be. In a low box they are smaller. */
function boxOf(box: BoardBox, most: number): string {
  const { x, y, w, h, kind, title } = box;
  const size = Math.min(most, h / 1.8);
  const [pad, small] = [size * 0.6, size * 0.85];
  const width = w - 2 * pad;
  const [step, less] = [size * 1.25, small * 1.35];
  const words = wordsOf(box);
  // There is always one line.
  const titles = linesOf(title.replace(/\s+/g, " ").trim(), width, size, Math.max(1, Math.min(words ? 2 : 4, Math.floor((h - pad) / step))));
  const top = pad / 2 + titles.length * step;
  const rest = linesOf(words, width, small, Math.max(0, Math.floor((h - top - pad / 2) / less)));
  return [
    // An svg of its own cuts off what goes over the edge.
    `<svg x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}"><title>${safe(title)}</title>`,
    `<rect class="box${kind === "conversation" ? " talk" : ""}" x="1" y="1" width="${n(w - 2)}" height="${n(h - 2)}" rx="5"/>${stripOf(box)}`,
    ...titles.map((line, at) => textAt("title", pad, pad / 2 + size + at * step, size, line)),
    ...rest.map((line, at) => textAt("words", pad, top + small + at * less, small, line)),
    "</svg>",
  ].join("");
}

/** Between the sides that look at each other. `beside`: these are the left and right ones. */
function endsOf(a: BoardArea, b: BoardArea) {
  const [dx, dy] = [b.x + b.w / 2 - a.x - a.w / 2, b.y + b.h / 2 - a.y - a.h / 2];
  const beside = a.x + a.w <= b.x || b.x + b.w <= a.x;
  const [sx, sy] = [Math.sign(dx) || 1, Math.sign(dy) || 1];
  const [x1, y1, x2, y2]: [number, number, number, number] = beside
    ? [a.x + a.w / 2 + (sx * a.w) / 2, a.y + a.h / 2, b.x + b.w / 2 - (sx * b.w) / 2, b.y + b.h / 2]
    : [a.x + a.w / 2, a.y + a.h / 2 + (sy * a.h) / 2, b.x + b.w / 2, b.y + b.h / 2 - (sy * b.h) / 2];
  return { beside, x1, y1, x2, y2 };
}
function middleOf(a: BoardArea, b: BoardArea) {
  const { x1, y1, x2, y2 } = endsOf(a, b);
  return { x: (x1 + x2) / 2, y: (y1 + y2) / 2 };
}
/** From one box to the other. */
function pathOf(a: BoardArea, b: BoardArea): string {
  const { beside, x1, y1, x2, y2 } = endsOf(a, b);
  const bend = beside ? [(x1 + x2) / 2, y1, (x1 + x2) / 2, y2] : [x1, (y1 + y2) / 2, x2, (y1 + y2) / 2];
  return `M${n(x1)} ${n(y1)}C${bend.map(n).join(" ")} ${n(x2)} ${n(y2)}`;
}

/** Frames, lines and boxes on their ground. `boxOf` draws one box, with letters of a size for this canvas. */
export function drawn({ project, name, boxes, frames, lines, relations = [] }: Board, most: number, boxOf: (box: BoardBox, size: number) => Exclude<Text, string>): Exclude<Text, string> {
  const all: BoardArea[] = [...boxes, ...frames];
  const [left, top] = [Math.min(...all.map(({ x }) => x)), Math.min(...all.map(({ y }) => y))];
  const [right, bottom] = [Math.max(...all.map(({ x, w }) => x + w)), Math.max(...all.map(({ y, h }) => y + h))];
  // A large canvas is shown smaller, so its titles are larger.
  const scale = Math.min(most, Math.max(1, (right - left) / 1400));
  const size = 14 * scale;
  // Room for the title of a frame, which stands on it.
  const [x, y] = [left - MARGIN, top - MARGIN - size];
  const [w, h] = [right - x + MARGIN, bottom - y + MARGIN];
  const byId = new Map<string, BoardArea>([...frames, ...boxes].map((one) => [one.id, one]));
  const joined = relations.flatMap((one) => { const [a, b] = [byId.get(one.from), byId.get(one.to)]; return a && b ? [{ ...one, a, b }] : []; });
  const ground = [
    `<svg xmlns="http://www.w3.org/2000/svg" role="img" width="${n(w)}" height="${n(h)}" viewBox="${n(x)} ${n(y)} ${n(w)} ${n(h)}">`,
    `<title>${safe(project === name ? name : `${project}: ${name}`)}</title>`,
    `<style>${STYLE}\n</style>`,
    `<defs><marker id="tip" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path class="tip" d="M0 0L8 4L0 8z"/></marker></defs>`,
    `<rect class="sea" x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}"/>`,
    ...frames.map((frame) => `<rect class="frame" x="${n(frame.x)}" y="${n(frame.y)}" width="${n(frame.w)}" height="${n(frame.h)}" rx="8"${frame.colour ? ` style="fill:${STRONG[frame.colour]};fill-opacity:.14;stroke:${STRONG[frame.colour]}"` : ""}/>${linesOf(frame.title, frame.w, size, 1).map((line) => textAt("frame-title", frame.x + 2, frame.y - size * 0.4, size, line)).join("")}`),
    ...lines.map(({ from, to, kind }) => `<path class="edge${kind === "given" ? " given" : ""}" marker-end="url(#tip)" d="${pathOf(byId.get(from)!, byId.get(to)!)}"/>`),
    ...joined.map(({ a, b, plain }) => `<path class="edge"${plain ? "" : ' marker-end="url(#tip)"'} d="${pathOf(a, b)}"/>`),
  ];
  // In the middle of the way, over the boxes, so that they can be read.
  const labels = joined.flatMap(({ a, b, label }) => { const at = middleOf(a, b); return label ? [`${textAt("said", at.x, at.y + size * 0.3, size * 0.85, label)}\n`] : []; });
  return [`${ground.join("\n")}\n`, ...boxes.flatMap((box) => [...boxOf(box, size), "\n"]), ...labels, "</svg>\n"];
}

/** `link`: where a click on a box leads. */
export const mapOf = (board: Board, link?: (box: BoardBox) => string): string => drawn(board, 2.5, (box, size) => [link ? `<a href="${safe(link(box))}">${boxOf(box, size)}</a>` : boxOf(box, size)]).join("");
