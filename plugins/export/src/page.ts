import { Marked } from "marked";
import type { Board, BoardBox, Text } from "../../../src/plugin-api.ts";
import { STRONG } from "./colours.ts";
import { COLOURS, mapOf } from "./map.ts";
import { leadsTo, outlineOf } from "./outline.ts";
import { bodyOf, isWeb, safe } from "./text.ts";

/** One page that needs nothing else, for a browser and for paper. The map on top leads to each box. It uses the colours that the map brings. */
const STYLE = `${COLOURS}
body{margin:0 auto;padding:32px 20px 60px;max-width:760px;background:var(--sea);color:var(--ink);font:16px/1.55 system-ui,-apple-system,"Segoe UI",sans-serif;overflow-wrap:anywhere}
a{color:var(--deep)}header svg{max-width:100%;height:auto}h1{margin:0 0 4px}.of{color:var(--mut);margin:0 0 20px}
section>h2{margin:40px 0 0}article{margin:16px 0;padding:14px 18px;background:var(--paper);border:1px solid var(--line);border-radius:8px}
article.talk{border-color:var(--deep)}article:target{outline:3px solid var(--deep)}article>:is(h2,h3):first-child{margin:0 0 8px;font-size:1.2em}
article img{max-width:100%;height:auto}pre{overflow:auto;padding:10px;background:var(--soft);border-radius:4px;font-size:13px;white-space:pre-wrap}code{font-size:.9em}
table{border-collapse:collapse;display:block;overflow:auto}td,th{border:1px solid var(--line);padding:4px 8px;text-align:left}blockquote{margin:0;padding-left:14px;border-left:3px solid var(--line);color:var(--mut)}
.to{margin:12px 0 0;padding:0;list-style:none;color:var(--mut);font-size:14px}
@media print{:root{--sea:#fff!important;--paper:#fff!important;--ink:#000!important;--deep:#00563e!important;--mut:#444!important;--line:#bbb!important;--soft:#f3f3f3!important}body{padding:0;max-width:none;font-size:11pt}header svg{max-height:45vh}h2,h3{break-after:avoid}img,tr{break-inside:avoid}}`;

/** Markdown from anywhere: tags in it are words, links go only to the web, and pictures are their names. */
const marked = new Marked({
  gfm: true,
  renderer: {
    html: ({ text }) => safe(text),
    link({ href, tokens }) { const says = this.parser.parseInline(tokens); return isWeb(href) || /^mailto:/i.test(href) ? `<a href="${safe(href)}" rel="noreferrer">${says}</a>` : says; },
    image: ({ text, href }) => `[${safe(text || href)}]`,
    // Below the heading of the box.
    heading({ tokens, depth }) { const level = Math.min(6, depth + 2); return `<h${level}>${this.parser.parseInline(tokens)}</h${level}>\n`; },
    checkbox: ({ checked }) => (checked ? "☑ " : "☐ "),
  },
});
const shown = (text: string) => marked.parse(text.toWellFormed(), { async: false });

export function pageOf(board: Board, name: string): Text {
  const ids = new Map(board.boxes.map(({ id }, at) => [id, `box-${at + 1}`]));
  const article = (box: BoardBox, level: number): Exclude<Text, string> => {
    const text = bodyOf(box);
    const isText = box.kind === "note" || box.kind === "conversation";
    const to = leadsTo(board, box.id);
    return [
      `<article id="${ids.get(box.id)}"${box.kind === "conversation" ? ` class="talk"` : ""}${box.colour ? ` style="border-top:4px solid ${STRONG[box.colour]}"` : ""}><h${level}>${safe(box.title)}</h${level}>\n`,
      ...(box.mime?.startsWith("image/") ? [`<img alt="${safe(box.title)}" src="`, { box: box.id }, `">\n`] : []),
      box.address ? `<p>${isWeb(box.address) ? `<a href="${safe(box.address)}" rel="noreferrer">${safe(box.address)}</a>` : safe(box.address)}</p>\n` : "",
      text ? (isText ? shown(text) : box.address ? `<p>${safe(text)}</p>\n` : `<pre>${safe(text)}</pre>\n`) : "",
      to.length ? `<ul class="to">${to.map(({ says, title, box }) => `<li>${safe(says)}: ${box ? `<a href="#${ids.get(box.id)}">${safe(title)}</a>` : safe(title)}</li>`).join("")}</ul>` : "",
      "</article>\n",
    ];
  };
  return [
    // Nothing in it can run or load, wherever the page is opened.
    `<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"><meta name="viewport" content="width=device-width"><meta name="color-scheme" content="light dark"><title>${safe(name)}</title><style>${STYLE}\n</style></head><body>\n`,
    `<header><h1>${safe(name)}</h1>${board.project === name ? "" : `<p class="of">${safe(board.project)}</p>`}\n${board.boxes.length > 1 ? mapOf(board, ({ id }) => `#${ids.get(id)}`) : ""}</header>\n`,
    ...outlineOf(board).flatMap(({ title, boxes }) => ["<section>", title === undefined ? "" : `<h2>${safe(title)}</h2>\n`, ...boxes.flatMap((box) => article(box, title === undefined ? 2 : 3)), "</section>\n"]),
    "</body></html>\n",
  ];
}
