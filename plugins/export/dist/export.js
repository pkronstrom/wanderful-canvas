/*!
marked

# License information

## Contribution License Agreement

If you contribute code to this project, you are implicitly allowing your code
to be distributed under the MIT license. You are also implicitly verifying that
all code is your original work. `</legalese>`

## Marked

Copyright (c) 2018+, MarkedJS (https://github.com/markedjs/)
Copyright (c) 2011-2018, Christopher Jeffrey (https://github.com/chjj/)

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.

## Markdown

Copyright © 2004, John Gruber
http://daringfireball.net/
All rights reserved.

Redistribution and use in source and binary forms, with or without modification, are permitted provided that the following conditions are met:

* Redistributions of source code must retain the above copyright notice, this list of conditions and the following disclaimer.
* Redistributions in binary form must reproduce the above copyright notice, this list of conditions and the following disclaimer in the documentation and/or other materials provided with the distribution.
* Neither the name “Markdown” nor the names of its contributors may be used to endorse or promote products derived from this software without specific prior written permission.

This software is provided by the copyright holders and contributors “as is” and any express or implied warranties, including, but not limited to, the implied warranties of merchantability and fitness for a particular purpose are disclaimed. In no event shall the copyright owner or contributors be liable for any direct, indirect, incidental, special, exemplary, or consequential damages (including, but not limited to, procurement of substitute goods or services; loss of use, data, or profits; or business interruption) however caused and on any theory of liability, whether in contract, strict liability, or tort (including negligence or otherwise) arising in any way out of the use of this software, even if advised of the possibility of such damage.
*/
// @bun
// src/colours.ts
var STRONG = { yellow: "#e0a800", red: "#e0574a", green: "#3f9d63", blue: "#3d86d6", violet: "#8a68cf", grey: "#7d8786" };
var OBSIDIAN = { ...STRONG, red: "1", yellow: "3", green: "4", violet: "6" };
var LIGHT = { yellow: "#f9ebc2", red: "#f8dad7", green: "#d3e9db", blue: "#d4e4f6", violet: "#e5def4", grey: "#e1e4e4" };

// src/roomy.ts
function roomy(board, heightOf) {
  const high = new Map(board.boxes.map((box) => [box, Math.max(box.h, Math.ceil(heightOf(box)))]));
  const frames = new Set(board.frames);
  const all = [...board.frames, ...board.boxes];
  const isIn = (one, frame) => one !== frame && one.x >= frame.x && one.y >= frame.y && one.x + one.w <= frame.x + frame.w && one.y + one.h <= frame.y + frame.h && one.w * one.h < frame.w * frame.h;
  const tops = new Map;
  const ends = new Map;
  const topOf = (one) => {
    const known = tops.get(one);
    if (known !== undefined)
      return known;
    const top = all.reduce((most, above) => above !== one && above.h > 0 && above.y + above.h <= one.y ? Math.max(most, endOf(above) + one.y - above.y - above.h) : most, one.y);
    tops.set(one, top);
    return top;
  };
  const endOf = (one) => {
    const known = ends.get(one);
    if (known !== undefined)
      return known;
    const own = topOf(one) + (high.get(one) ?? one.h);
    const end = frames.has(one) ? all.reduce((most, inside) => isIn(inside, one) ? Math.max(most, endOf(inside) + one.y + one.h - inside.y - inside.h) : most, own) : own;
    ends.set(one, end);
    return end;
  };
  const moved = (one) => ({ ...one, y: topOf(one), h: endOf(one) - topOf(one) });
  for (const one of all.toSorted((a, b) => a.y - b.y))
    topOf(one);
  return { ...board, boxes: board.boxes.map(moved), frames: board.frames.map(moved) };
}

// src/text.ts
var safe = (text) => text.toWellFormed().replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
var plain = (text) => text.slice(0, 3000).replace(/^---\n[^]*?\n---\n/, "").replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/^\s*(```.*|[#>]+\s|[-*+]\s|\d+\.\s)/gm, "").replace(/\*\*|__|`/g, "").replace(/\*(\S[^*\n]*)\*/g, "$1").replace(/\s+/g, " ").trim();
var readable = (text) => text.toWellFormed().replace(/\r\n?/g, `
`).replace(/^---\n[^]*?\n---\n/, "").replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/^```.*$/gm, "").replace(/^([ \t]*)[-*+][ \t]/gm, "$1\u2022 ").replace(/^[ \t]*(#+|>)[ \t]/gm, "").replace(/\*\*|__|`/g, "").replace(/\*(\S[^*\n]*)\*/g, "$1").replace(/\t/g, "  ").replace(/\n{3,}/g, `

`).trim();
var signsOf = (text) => text.match(/\p{RI}{2}|.(?:[\p{M}\p{Emoji_Modifier}]|\u200d.)*/gsu) ?? [];
var wide = (sign) => sign.codePointAt(0) >= 4352 && !/^[\u2000-\u206f]/.test(sign) ? 1.1 : /^[\sijltfrI.,:;'|!()[\]]/.test(sign) ? 0.36 : /^[mwMW@%\u2026]/.test(sign) ? 0.95 : /^\p{Lu}/u.test(sign) ? 0.72 : 0.58;
var widthOf = (text, size) => signsOf(text).reduce((sum, sign) => sum + wide(sign), 0) * size;
function linesOf(text, width, size, most) {
  const room = width / size;
  const lines = [];
  let [line, used] = ["", 0];
  const next = () => {
    lines.push(line.trimEnd());
    [line, used] = ["", 0];
  };
  for (const word of text.split(" ").filter(Boolean)) {
    const needs = widthOf(word, 1);
    if (line && used + needs > room)
      next();
    for (const sign of signsOf(word)) {
      if (line && used + wide(sign) > room)
        next();
      [line, used] = [line + sign, used + wide(sign)];
      if (lines.length > most)
        break;
    }
    if (lines.length > most)
      break;
    [line, used] = [`${line} `, used + wide(" ")];
  }
  if (line.trim())
    next();
  if (lines.length <= most)
    return lines;
  if (most < 1)
    return [];
  const last = signsOf(lines[most - 1]);
  while (last.length && widthOf(last.join(""), 1) + wide("\u2026") > room)
    last.pop();
  return [...lines.slice(0, most - 1), `${last.join("").trimEnd()}\u2026`];
}
var isWeb = (address) => /^https?:\/\//i.test(address);
var cut = (text, most) => text.length > most ? `${text.slice(0, most)}\u2026` : text;
function bodyOf({ kind, title, text = "", mime = "", path = "" }) {
  const [first = "", ...rest] = text.trim().split(`
`);
  const words = first.replace(/^#+\s*/, "").trim() === title.trim() ? rest.join(`
`).trim() : text.trim();
  if (kind === "note" || kind === "conversation")
    return words;
  return cut(words, /^text\/|json|xml|yaml/.test(mime) || /\.(csv|tsv|txt|json|ya?ml|toml)$/i.test(path) ? 20000 : 600);
}

// src/excalidraw.ts
var [SIZE, STEP, PAD] = [14, 1.25, 10];
var MAX_TEXT = 6000;
var seedOf = (id) => [...id].reduce((sum, sign) => Math.imul(sum, 31) + sign.codePointAt(0) & 2147483647, 7) || 1;
function wordsOf({ title, text, address, closed }) {
  if (closed)
    return title;
  const words = readable(text ?? "");
  const rest = words.startsWith(title) ? words.slice(title.length).trim() : words;
  return [title, rest.length > MAX_TEXT ? `${rest.slice(0, MAX_TEXT)}\u2026` : rest || address].filter(Boolean).join(`

`);
}
var wrapped = (words, w) => words.split(`
`).flatMap((line) => line.trim() ? linesOf(line, w - 2 * PAD, SIZE, Infinity) : [""]);
var base = (id, type, place) => ({
  id,
  type,
  ...place,
  angle: 0,
  strokeColor: "#1e1e1e",
  backgroundColor: "transparent",
  fillStyle: "solid",
  strokeWidth: 1,
  strokeStyle: "solid",
  roughness: 0,
  opacity: 100,
  groupIds: [],
  frameId: null,
  roundness: null,
  seed: seedOf(id),
  version: 1,
  versionNonce: seedOf(`${id} `),
  isDeleted: false,
  boundElements: null,
  updated: 1,
  link: null,
  locked: false
});
var round = (value) => Math.round(value);
function sceneOf(given) {
  const words = new Map(given.boxes.map((box) => [box.id, wordsOf(box)]));
  const { boxes, frames, lines, relations = [] } = roomy(given, (box) => wrapped(words.get(box.id), box.w).length * SIZE * STEP + 2 * PAD);
  const byId = new Map([...frames, ...boxes].map((one) => [one.id, one]));
  const all = [...lines, ...relations.map((one) => ({ ...one, kind: "related" }))];
  const arrows = all.flatMap((line) => {
    const [a, b] = [byId.get(line.from), byId.get(line.to)];
    return a && b ? [{ ...line, id: `${line.kind} ${line.from} ${line.to}`, a, b }] : [];
  });
  const shapes = boxes.flatMap((box) => {
    const { id, x, y, w, h, kind, address, colour } = box;
    const frame = frames.filter((one) => x >= one.x && y >= one.y && x + w <= one.x + one.w && y + h <= one.y + one.h).sort((a, b) => a.w * a.h - b.w * b.h)[0]?.id ?? null;
    const rows = wrapped(words.get(id), w);
    const text = `${id} text`;
    return [
      {
        ...base(id, "rectangle", { x: round(x), y: round(y), width: round(w), height: round(h) }),
        frameId: frame,
        roundness: { type: 3 },
        backgroundColor: colour ? LIGHT[colour] : "#ffffff",
        ...kind === "conversation" && { strokeColor: "#2f9e44", strokeWidth: 2 },
        link: address && /^https?:\/\//i.test(address) ? address : null,
        boundElements: [{ id: text, type: "text" }, ...arrows.filter(({ a, b }) => a.id === id || b.id === id).map((one) => ({ id: one.id, type: "arrow" }))]
      },
      {
        ...base(text, "text", { x: round(x + PAD), y: round(y + PAD), width: round(w - 2 * PAD), height: round(rows.length * SIZE * STEP) }),
        frameId: frame,
        text: rows.join(`
`),
        originalText: words.get(id),
        fontSize: SIZE,
        fontFamily: 2,
        textAlign: "left",
        verticalAlign: "top",
        containerId: id,
        lineHeight: STEP,
        autoResize: true
      }
    ];
  });
  const joined = arrows.flatMap(({ id, kind, a, b, label, plain: plain2 }) => {
    const beside = a.x + a.w <= b.x || b.x + b.w <= a.x;
    const [sx, sy] = [b.x + b.w / 2 >= a.x + a.w / 2 ? 1 : -1, b.y + b.h / 2 >= a.y + a.h / 2 ? 1 : -1];
    const [from, to] = beside ? [[(1 + sx) / 2, 0.5], [(1 - sx) / 2, 0.5]] : [[0.5, (1 + sy) / 2], [0.5, (1 - sy) / 2]];
    const [x1, y1, x2, y2] = [a.x + a.w * from[0], a.y + a.h * from[1], b.x + b.w * to[0], b.y + b.h * to[1]].map(round);
    const bound = (elementId, fixedPoint) => ({ elementId, fixedPoint, focus: 0, gap: 1, mode: "orbit" });
    const [text, width] = [`${id} text`, label ? Math.ceil(label.length * SIZE * 0.55) : 0];
    const arrow = {
      ...base(id, "arrow", { x: x1, y: y1, width: Math.abs(x2 - x1), height: Math.abs(y2 - y1) }),
      strokeColor: "#868e96",
      strokeStyle: kind === "given" ? "dashed" : "solid",
      roundness: { type: 2 },
      points: [[0, 0], [x2 - x1, y2 - y1]],
      startBinding: bound(a.id, from),
      endBinding: bound(b.id, to),
      startArrowhead: null,
      endArrowhead: plain2 ? null : "arrow",
      elbowed: false,
      ...label && { boundElements: [{ id: text, type: "text" }] }
    };
    if (!label)
      return [arrow];
    return [arrow, {
      ...base(text, "text", { x: round((x1 + x2 - width) / 2), y: round((y1 + y2 - SIZE * STEP) / 2), width, height: round(SIZE * STEP) }),
      text: label,
      originalText: label,
      fontSize: SIZE,
      fontFamily: 2,
      textAlign: "center",
      verticalAlign: "middle",
      containerId: id,
      lineHeight: STEP,
      autoResize: true
    }];
  });
  const areas = frames.map(({ id, title, x, y, w, h, colour }) => ({
    ...base(id, "frame", { x: round(x), y: round(y), width: round(w), height: round(h) }),
    strokeColor: colour ? STRONG[colour] : "#bbb",
    name: title,
    ...arrows.some(({ a, b }) => a.id === id || b.id === id) && { boundElements: arrows.filter(({ a, b }) => a.id === id || b.id === id).map((one) => ({ id: one.id, type: "arrow" })) }
  }));
  return `${JSON.stringify({ type: "excalidraw", version: 2, source: "Wanderful", elements: [...joined, ...shapes, ...areas], appState: { viewBackgroundColor: "#ffffff" }, files: {} }, null, 1)}
`;
}

// src/map.ts
var MARGIN = 24;
var COLOURS = `
:root{--sea:#edf5f0;--paper:#fff;--ink:#172c25;--deep:#007453;--mut:#475e56;--line:#a9c2b5;--soft:#e0ece5}
@media (prefers-color-scheme:dark){:root{--sea:#101e19;--paper:#1b3028;--ink:#e1f5ea;--deep:#66e3af;--mut:#adc6b9;--line:#4c7060;--soft:#182a23}}`;
var STYLE = `${COLOURS}
text{font-family:system-ui,-apple-system,"Segoe UI",sans-serif;fill:var(--ink)}
.sea{fill:var(--sea)}.frame{fill:var(--soft);stroke:var(--line)}.frame-title,.words{fill:var(--mut)}.title,.frame-title{font-weight:600}
.box{fill:var(--paper);stroke:var(--line)}.talk{stroke:var(--deep);stroke-width:2}
.edge{fill:none;stroke:var(--mut);stroke-width:1.5}.given{stroke-dasharray:5 4}.tip{fill:var(--mut)}
.said{fill:var(--ink);text-anchor:middle;stroke:var(--sea);stroke-width:4;paint-order:stroke}`;
var n = (value) => String(Math.round(value));
var stripOf = ({ colour, w }) => colour ? `<rect x="1" y="1" width="${n(w - 2)}" height="4" rx="2" fill="${STRONG[colour]}"/>` : "";
var siteOf = (address) => {
  try {
    return new URL(address).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
};
function wordsOf2({ title, text, address, closed }) {
  if (closed)
    return "";
  const words = plain(text ?? "");
  return (words.startsWith(title) ? words.slice(title.length).trim() : words) || siteOf(address ?? "");
}
var textAt = (kind, x, y, size, line) => `<text class="${kind}" x="${n(x)}" y="${n(y)}" font-size="${n(size)}">${safe(line)}</text>`;
function boxOf(box, most) {
  const { x, y, w, h, kind, title } = box;
  const size = Math.min(most, h / 1.8);
  const [pad, small] = [size * 0.6, size * 0.85];
  const width = w - 2 * pad;
  const [step, less] = [size * 1.25, small * 1.35];
  const words = wordsOf2(box);
  const titles = linesOf(title.replace(/\s+/g, " ").trim(), width, size, Math.max(1, Math.min(words ? 2 : 4, Math.floor((h - pad) / step))));
  const top = pad / 2 + titles.length * step;
  const rest = linesOf(words, width, small, Math.max(0, Math.floor((h - top - pad / 2) / less)));
  return [
    `<svg x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}"><title>${safe(title)}</title>`,
    `<rect class="box${kind === "conversation" ? " talk" : ""}" x="1" y="1" width="${n(w - 2)}" height="${n(h - 2)}" rx="5"/>${stripOf(box)}`,
    ...titles.map((line, at) => textAt("title", pad, pad / 2 + size + at * step, size, line)),
    ...rest.map((line, at) => textAt("words", pad, top + small + at * less, small, line)),
    "</svg>"
  ].join("");
}
function endsOf(a, b) {
  const [dx, dy] = [b.x + b.w / 2 - a.x - a.w / 2, b.y + b.h / 2 - a.y - a.h / 2];
  const beside = a.x + a.w <= b.x || b.x + b.w <= a.x;
  const [sx, sy] = [Math.sign(dx) || 1, Math.sign(dy) || 1];
  const [x1, y1, x2, y2] = beside ? [a.x + a.w / 2 + sx * a.w / 2, a.y + a.h / 2, b.x + b.w / 2 - sx * b.w / 2, b.y + b.h / 2] : [a.x + a.w / 2, a.y + a.h / 2 + sy * a.h / 2, b.x + b.w / 2, b.y + b.h / 2 - sy * b.h / 2];
  return { beside, x1, y1, x2, y2 };
}
function middleOf(a, b) {
  const { x1, y1, x2, y2 } = endsOf(a, b);
  return { x: (x1 + x2) / 2, y: (y1 + y2) / 2 };
}
function pathOf(a, b) {
  const { beside, x1, y1, x2, y2 } = endsOf(a, b);
  const bend = beside ? [(x1 + x2) / 2, y1, (x1 + x2) / 2, y2] : [x1, (y1 + y2) / 2, x2, (y1 + y2) / 2];
  return `M${n(x1)} ${n(y1)}C${bend.map(n).join(" ")} ${n(x2)} ${n(y2)}`;
}
function drawn({ project, name, boxes, frames, lines, relations = [] }, most, boxOf2) {
  const all = [...boxes, ...frames];
  const [left, top] = [Math.min(...all.map(({ x: x2 }) => x2)), Math.min(...all.map(({ y: y2 }) => y2))];
  const [right, bottom] = [Math.max(...all.map(({ x: x2, w: w2 }) => x2 + w2)), Math.max(...all.map(({ y: y2, h: h2 }) => y2 + h2))];
  const scale = Math.min(most, Math.max(1, (right - left) / 1400));
  const size = 14 * scale;
  const [x, y] = [left - MARGIN, top - MARGIN - size];
  const [w, h] = [right - x + MARGIN, bottom - y + MARGIN];
  const byId = new Map([...frames, ...boxes].map((one) => [one.id, one]));
  const joined = relations.flatMap((one) => {
    const [a, b] = [byId.get(one.from), byId.get(one.to)];
    return a && b ? [{ ...one, a, b }] : [];
  });
  const ground = [
    `<svg xmlns="http://www.w3.org/2000/svg" role="img" width="${n(w)}" height="${n(h)}" viewBox="${n(x)} ${n(y)} ${n(w)} ${n(h)}">`,
    `<title>${safe(project === name ? name : `${project}: ${name}`)}</title>`,
    `<style>${STYLE}
</style>`,
    `<defs><marker id="tip" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path class="tip" d="M0 0L8 4L0 8z"/></marker></defs>`,
    `<rect class="sea" x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}"/>`,
    ...frames.map((frame) => `<rect class="frame" x="${n(frame.x)}" y="${n(frame.y)}" width="${n(frame.w)}" height="${n(frame.h)}" rx="8"${frame.colour ? ` style="fill:${STRONG[frame.colour]};fill-opacity:.14;stroke:${STRONG[frame.colour]}"` : ""}/>${linesOf(frame.title, frame.w, size, 1).map((line) => textAt("frame-title", frame.x + 2, frame.y - size * 0.4, size, line)).join("")}`),
    ...lines.map(({ from, to, kind }) => `<path class="edge${kind === "given" ? " given" : ""}" marker-end="url(#tip)" d="${pathOf(byId.get(from), byId.get(to))}"/>`),
    ...joined.map(({ a, b, plain: plain2 }) => `<path class="edge"${plain2 ? "" : ' marker-end="url(#tip)"'} d="${pathOf(a, b)}"/>`)
  ];
  const labels = joined.flatMap(({ a, b, label }) => {
    const at = middleOf(a, b);
    return label ? [`${textAt("said", at.x, at.y + size * 0.3, size * 0.85, label)}
`] : [];
  });
  return [`${ground.join(`
`)}
`, ...boxes.flatMap((box) => [...boxOf2(box, size), `
`]), ...labels, `</svg>
`];
}
var mapOf = (board, link) => drawn(board, 2.5, (box, size) => [link ? `<a href="${safe(link(box))}">${boxOf(box, size)}</a>` : boxOf(box, size)]).join("");

// src/outline.ts
function inOrder(boxes) {
  const rows = [];
  for (const box of boxes.toSorted((a, b) => a.y - b.y)) {
    const row = rows.at(-1);
    if (row && box.y < row[0].y + 60)
      row.push(box);
    else
      rows.push([box]);
  }
  return rows.flatMap((row) => row.sort((a, b) => a.x - b.x));
}
function outlineOf({ boxes, frames }) {
  const named = frames.toSorted((a, b) => a.y - b.y || a.x - b.x).map(({ id, title }) => ({ title: title.trim() || "Frame", boxes: inOrder(boxes.filter(({ frame }) => frame === id)) }));
  return [{ boxes: inOrder(boxes.filter(({ frame }) => !frame)) }, ...named].filter((part) => part.boxes.length);
}
function leadsTo(board, id) {
  const says = { branch: "Goes on in", made: "Made", given: "Given to" };
  const boxOf2 = (id2) => board.boxes.find((one) => one.id === id2);
  const frameOf = (id2) => {
    const found = board.frames.find((one) => one.id === id2);
    return found && (found.title.trim() || "Frame");
  };
  const given = board.lines.filter(({ from }) => from === id).flatMap(({ to, kind }) => {
    const box = boxOf2(to);
    return box ? [{ says: says[kind], title: box.title, box }] : [];
  });
  const drawn2 = (board.relations ?? []).flatMap(({ from, to, label, plain: plain2 }) => {
    const words = label?.replace(/\s+/g, " ").trim();
    if (from === id) {
      const box = boxOf2(to), title = box?.title ?? frameOf(to);
      return title === undefined ? [] : [{ says: words || (plain2 ? "Goes with" : "Leads to"), title, ...box && { box } }];
    }
    const frame = to === id ? frameOf(from) : undefined;
    return frame === undefined ? [] : [{ says: words ? `${words}, from` : "From", title: frame }];
  });
  return [...given, ...drawn2];
}

// src/markdown.ts
var oneLine = (text) => text.replace(/\s+/g, " ").trim();
var plain2 = (text) => oneLine(text).replace(/[\\[\]<>*_`#|~]/g, "\\$&");
var target = (path) => `<${path.replace(/[<>\\]/g, (sign) => encodeURIComponent(sign))}>`;
var block = (text) => {
  const fence = "`".repeat(Math.max(3, ...[...text.matchAll(/`+/g)].map(([one]) => one.length + 1)));
  return `${fence}
${text}
${fence}`;
};
function lower(text, by) {
  let fence = "";
  return text.split(`
`).map((line) => {
    const mark = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (mark && !fence)
      fence = mark;
    else if (mark && mark[0] === fence[0] && mark.length >= fence.length && !line.trim().slice(mark.length))
      fence = "";
    else if (!fence)
      return line.replace(/^(#{1,6})(?=\s)/, (signs) => "#".repeat(Math.min(6, signs.length + by)));
    return line;
  }).join(`
`);
}
function page(board, shown) {
  const parts = outlineOf(board).flatMap(({ title, boxes }) => {
    const level = title === undefined ? 2 : 3;
    return [...title === undefined ? [] : [`## ${plain2(title)}`], ...boxes.flatMap((box) => {
      const lines = leadsTo(board, box.id).map(({ says, title: title2 }) => `- ${plain2(says)}: ${plain2(title2)}`);
      return [`${"#".repeat(level)} ${plain2(box.title)}`, shown(box, level), lines.join(`
`)];
    })];
  });
  return `${[`# ${plain2(board.name)}`, ...parts].filter(Boolean).join(`

`)}
`;
}
var markdownOf = (board) => page(board, (box, level) => {
  const text = bodyOf(box);
  if (box.kind === "note" || box.kind === "conversation")
    return lower(text, level);
  if (box.address)
    return isWeb(box.address) ? target(box.address) : plain2(box.address);
  return [box.path && `File: ${plain2(box.path)}`, text && block(text)].filter(Boolean).join(`

`);
});
var same = (name) => name.normalize("NFC").toLowerCase();
function places(board) {
  const taken = new Set;
  const free = (path) => {
    const [, stem, end] = /^(.*?)(\.[^./]*)?$/s.exec(path);
    for (let number = 1;; number++) {
      const wanted = number === 1 ? path : `${stem} ${number}${end ?? ""}`;
      if (!taken.has(same(wanted)))
        return taken.add(same(wanted)), wanted;
    }
  };
  const named = (title, end) => `${[...oneLine(title.replace(/[/\\:*?"<>|\u0000-\u001f\u007f]/g, " "))].slice(0, 80).join("").replace(/^[. ]+|[. ]+$/g, "") || "Untitled"}${end}`;
  const paths = new Map(board.boxes.flatMap((box) => {
    const isText = box.kind === "note" || box.kind === "conversation";
    if (!isText && !box.path)
      return [];
    const inside = box.path && !/(^|\/)\.|\\/.test(box.path) ? box.path : `${box.kind === "conversation" ? "conversations/" : isText ? "" : "files/"}${named(box.path?.split("/").at(-1) ?? box.title, "").replace(isText ? /\.md$/i : /$^/, "")}${isText ? ".md" : ""}`;
    return [[box.id, free(inside)]];
  }));
  return { paths, index: free(named(board.name, ".md")) };
}
function archiveOf(board) {
  const { paths, index } = places(board);
  const isText = ({ kind }) => kind === "note" || kind === "conversation";
  const text = page(board, (box) => {
    const path = paths.get(box.id);
    if (box.address)
      return isWeb(box.address) ? target(box.address) : plain2(box.address);
    return path ? `${box.mime?.startsWith("image/") ? "!" : ""}[${plain2(path)}](${target(path)})` : "";
  });
  return { files: [{ name: index, text }, ...board.boxes.flatMap((box) => {
    const path = paths.get(box.id);
    return !path ? [] : [isText(box) ? { name: path, text: box.text ?? "" } : { name: path, box: box.id }];
  })] };
}

// src/obsidian.ts
var SHOWN = /\.(md|canvas|base|png|jpe?g|gif|bmp|svg|webp|avif|pdf|mp3|wav|m4a|ogg|3gp|flac|mp4|webm|ogv|mov|mkv)$/i;
var MAX_TEXT2 = 20000;
var LEAST = 60;
var GAP = 8;
var SEEN = /\.(png|jpe?g|gif|bmp|svg|webp|avif|mp4|webm|ogv|mov|mkv)$/i;
var canShow = (path) => SHOWN.test(path) && !path.includes("#") && !path.split("/").some((step) => step.startsWith("."));
var embed = (path) => `![](${encodeURI(path).replace(/[()]/g, (sign) => sign === "(" ? "%28" : "%29")})`;
var plain3 = (title) => title.replace(/\s+/g, " ").trim().replace(/[\\[\]<>*_`#|~=$%^]/g, "\\$&");
var isWeb2 = (address) => /^https?:\/\//i.test(address);
var block2 = (text) => {
  const fence = "`".repeat(Math.max(3, ...[...text.matchAll(/`+/g)].map(([one]) => one.length + 1)));
  return `${fence}
${text}
${fence}`;
};
function cardOf(box, all) {
  if (box.path && box.kind !== "link" && canShow(box.path))
    return SEEN.test(box.path) ? { type: "text", text: embed(box.path) } : { type: "file", file: box.path };
  if (box.address && isWeb2(box.address))
    return { type: "link", url: box.address };
  const to = box.to === undefined ? undefined : all.get(box.to);
  if (to && to.kind !== "ref")
    return cardOf(to, all);
  const words = box.text && (box.text.length > MAX_TEXT2 ? `${box.text.slice(0, MAX_TEXT2)}\u2026` : box.text);
  if (words && (box.kind === "note" || box.kind === "conversation"))
    return { type: "text", text: words };
  return { type: "text", text: [`**${plain3(box.title)}**`, words && block2(words)].filter(Boolean).join(`

`) };
}
var beside = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w;
function heightOf(box, boxes) {
  const wanted = Math.max(LEAST, box.h);
  const below = boxes.filter((one) => one !== box && beside(one, box) && one.y >= box.y + (box.guessed ? Math.min(box.h, LEAST) / 2 : box.h));
  const room = Math.min(...below.map((one) => one.y)) - GAP - box.y;
  return Math.max(20, Math.min(wanted, room));
}
var middle = ({ x, y, width, height }) => [x + width / 2, y + height / 2];
function sidesOf(from, to) {
  const [[ax, ay], [bx, by]] = [middle(from), middle(to)];
  if (from.x + from.width <= to.x)
    return ["right", "left"];
  if (to.x + to.width <= from.x)
    return ["left", "right"];
  return by === ay ? bx >= ax ? ["right", "left"] : ["left", "right"] : by > ay ? ["bottom", "top"] : ["top", "bottom"];
}
var nodeOf = ({ id, ...place }, { type, ...what }) => ({ id, type, ...what, ...place });
var placeOf = ({ id, x, y, w, colour }, height) => ({ id, x: Math.round(x), y: Math.round(y), width: Math.round(w), height: Math.round(height), ...colour && { color: OBSIDIAN[colour] } });
function canvasOf({ boxes, frames, lines, relations = [] }) {
  const all = new Map(boxes.map((box) => [box.id, box]));
  const places2 = new Map(boxes.map((box) => [box.id, placeOf(box, heightOf(box, boxes))]));
  const nodes = [
    ...frames.map((frame) => {
      const { id, ...place } = placeOf(frame, frame.h);
      return { id, type: "group", ...place, label: frame.title };
    }),
    ...boxes.map((box) => nodeOf(places2.get(box.id), cardOf(box, all)))
  ];
  const edges = lines.map(({ from, to, kind }) => {
    const [fromSide, toSide] = sidesOf(places2.get(from), places2.get(to));
    return { id: `${kind} ${from} ${to}`, fromNode: from, fromSide, toNode: to, toSide };
  });
  const ends = new Map([...frames.map((frame) => [frame.id, placeOf(frame, frame.h)]), ...places2]);
  const drawn2 = relations.flatMap(({ from, to, label, plain: plain4 }) => {
    const [a, b] = [ends.get(from), ends.get(to)];
    if (!a || !b)
      return [];
    const [fromSide, toSide] = sidesOf(a, b);
    return [{ id: `related ${from} ${to}`, fromNode: from, fromSide, toNode: to, toSide, ...plain4 && { toEnd: "none" }, ...label && { label } }];
  });
  const list = (name, all2) => `	"${name}":[${all2.length ? `
${all2.map((one) => `		${JSON.stringify(one)}`).join(`,
`)}
	` : ""}]`;
  return `{
${list("nodes", nodes)},
${list("edges", [...edges, ...drawn2])}
}`;
}

// node_modules/marked/lib/marked.esm.js
function fe() {
  return { async: false, breaks: false, extensions: null, gfm: true, hooks: null, pedantic: false, renderer: null, silent: false, tokenizer: null, walkTokens: null };
}
var j = fe();
function Ue(a) {
  j = a;
}
var ge = { exec: () => null };
function le(a) {
  let e = [];
  return (n2) => {
    let t = Math.max(0, Math.min(3, n2 - 1)), s = e[t];
    return s || (s = a(t), e[t] = s), s;
  };
}
var Ot = /(^|[^\[])\^/g;
function g(a, e = "") {
  let n2 = typeof a == "string" ? a : a.source, t = { replace: (s, r) => {
    let i = typeof r == "string" ? r : r.source;
    return i = i.replace(Ot, "$1"), n2 = n2.replace(s, i), t;
  }, getRegex: () => new RegExp(n2, e) };
  return t;
}
var Ke = ((a = "") => {
  try {
    return !!new RegExp("(?<=1)(?<!1)" + a);
  } catch {
    return false;
  }
})();
var Tt = /(?!-[ \t])(?:\|[ \t]*)?:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)*(?:\|[ \t]*)?/;
var wt = g(/^ *([^\n ].*)\n {0,3}(delimiter)/).replace("delimiter", Tt).getRegex();
var Qe = /\[[\t\fxX\p{Z}]\]/u;
var Pt = { codeRemoveIndent: /^(?: {0,3}\t| {1,4})/gm, listInterruptsParagraph: /^ {0,3}(?:[*+-]|0{0,8}1[.)])[ \t]+[^ \t\n]/, indentCodeCompensation: /^( {1,3})(?:`{3}|~{3})/, beginningSpace: /^[ \t]{1,3}/, endingHash: /#$/, startingSpaceChar: /^ /, endingSpaceChar: / $/, endingSpaceTabChar: /[ \t]$/, nonSpaceChar: /[^ ]/, newLineCharGlobal: /\n/g, tabCharGlobal: /\t/g, leadingSpaceTab: /^[ \t]+/, leadingSpaceTabGlobal: /^[ \t]+/gm, multipleSpaceGlobal: /\s+/g, multipleSpaceTabGlobal: /[ \t\r\n]+/g, blankLine: /^[ \t]*$/, doubleBlankLine: /\n[ \t]*\n[ \t]*$/, textIndentedContinuation: /^(?:\n(?: {4}| {0,3}\t)[ \t]*[^ \t\n][^\n]*)+/, blockquoteStart: /^ {0,3}>/, blockquoteSetextReplace: /\n {0,3}((?:=+|-+)[ \t]*)(?=\n|$)/g, blockquoteSetextReplace2: /^ {0,3}>[ \t]?/gm, blockquoteMarkerWhitespace: /^( {0,3}>)(\t[ \t]*)/gm, blockquoteFenceOpen: /^ {0,3}(`{3,}(?=[^`]*$)|~{3,})/, blockquoteFenceClose: /^ {0,3}(`{3,}|~{3,})[ \t]*$/, blockquoteListItemStart: /^ {0,3}(?:[*+-]|\d{1,9}[.)])(?:[ \t]|$)/, nestedBlockMarker: /^ {0,3}(?:(?:[*+-]|\d{1,9}[.)])(?: |$)|> ?)/, listSetextUnderline: /^ {0,3}(?:=+|-+)[ \t]*$/, setextContinuationIndent: /\n[ \t]+/g, listReplaceNesting: /^ {1,4}(?=( {4})*[^ ])/g, listIsTask: g(/^marker[ \t]+\S/, "u").replace("marker", Qe).getRegex(), listReplaceTask: g(/^marker[ \t]+/, "u").replace("marker", Qe).getRegex(), listTaskCheckbox: Qe, anyLine: /\n.*\n/, hrefBrackets: /^<(.*)>$/, tableHeader: g(/^header(?:\n|$)/).replace("header", wt).getRegex(), tableDelimiter: /[:|]/, tableDelimiterRow: g(/^(?=[- \t]*[:|])[ \t]*delimiter$/).replace("delimiter", Tt).getRegex(), tableContent: /[^ \t\r\n]/, tableRowBlankLine: /\n[ \t]*$/, tableAlignChars: /^\||\|[ \t]*$/g, tableAlignRight: /^[ \t]*-+:[ \t]*$/, tableAlignCenter: /^[ \t]*:-+:[ \t]*$/, tableAlignLeft: /^[ \t]*:-+[ \t]*$/, startATag: /^<a /i, endATag: /^<\/a>/i, startPreScriptTag: /^<(pre|code|kbd|script)(\s|>)/i, endPreScriptTag: /^<\/(pre|code|kbd|script)(\s|>)/i, startAngleBracket: /^</, endAngleBracket: />$/, pedanticHrefTitle: /^([^'"]*[^\s])\s+(['"])(.*)\2/, unicodeAlphaNumeric: /[\p{L}\p{N}\p{M}\p{Cf}]/u, numericCharacterReference: /&#(?:(\d{1,7})|[Xx]([A-Fa-f0-9]{1,6}));/, numericCharacterReferenceOrAmpersand: /&#(?:(\d{1,7})|[Xx]([A-Fa-f0-9]{1,6}));|&(?!(#\d{1,7}|#[Xx][a-fA-F0-9]{1,6}|\w+);)/g, escapeTest: /[&<>"']/, escapeReplace: /[&<>"']/g, escapeTestNoEncode: /[<>"']|&(?!(#\d{1,7}|#[Xx][a-fA-F0-9]{1,6}|\w+);)/, escapeReplaceNoEncode: /[<>"']|&(?!(#\d{1,7}|#[Xx][a-fA-F0-9]{1,6}|\w+);)/g, caret: Ot, percentDecode: /%25/g, findPipe: /\|/g, splitPipe: / \|/, slashPipe: /\\\|/g, carriageReturn: /\r\n|\r/g, spaceLine: /^ +$/gm, notSpaceStart: /^\S*/, endingNewline: /\n$/, listItemRegex: (a) => new RegExp(`^( {0,3}${a})((?:[	 ][^\\n]*)?(?:\\n|$))`), nextBulletRegex: le((a) => new RegExp(`^ {0,${a}}(?:[*+-]|\\d{1,9}[.)])((?:[ 	][^\\n]*)?(?:\\n|$))`)), hrRegex: le((a) => new RegExp(`^ {0,${a}}((?:-[ 	]*){3,}|(?:_[ 	]*){3,}|(?:\\*[ 	]*){3,})(?:\\n+|$)`)), fencesBeginRegex: le((a) => new RegExp(`^ {0,${a}}(?:\`{3,}(?=[^\`\\n]*(?:\\n|$))|~~~)`)), headingBeginRegex: le((a) => new RegExp(`^ {0,${a}}#{1,6}(?:[ \\t\\n]|$)`)), pedanticHeadingBeginRegex: le((a) => new RegExp(`^ {0,${a}}#`)), htmlBeginRegex: le((a) => new RegExp(`^ {0,${a}}(?:</?(?:${Ve})(?:[ \\t]+|\\n|$|/?>)|<(?:(?:script|pre|style|textarea)(?:[\\s>]|$)|!--)|<\\?|<![A-Za-z]|<!\\[CDATA\\[)`, "i")), blockquoteBeginRegex: le((a) => new RegExp(`^ {0,${a}}>`)), nestedContainerMarkers: /^(?: {0,3}(?:(?:[*+-]|\d{1,9}[.)])[ \t]+|>[ \t]?))+/, listTextInterrupt: /^(?:[><]|#{1,6}(?:[ \t]|$)|```|~~~|(?:[*+-]|\d{1,9}[.)])(?:[ \t]|$)|(?:=+|-+)[ \t]*$|(?:[-*_][ \t]*){3,}$)|\|/ };
var on = /^(?:[ \t]*(?:\n|$))+/;
var an = /^((?: {4}| {0,3}\t)[^\n]+(?:\n(?:[ \t]*(?:\n|$))*)?)+/;
var ln = /^ {0,3}(`{3,}(?=[^`\n]*(?:\n|$))|~{3,})([^\n]*)(?:\n|$)(?:|([\s\S]*?)(?:\n|$))(?: {0,3}(?:(?=`)\1`*|(?=~)\1~*)[ \t]*(?=\n|$)|$)/;
var Le = /^ {0,3}((?:-[\t ]*){3,}|(?:_[ \t]*){3,}|(?:\*[ \t]*){3,})(?:\n+|$)/;
var un = /^ {0,3}(#{1,6})(?=[ \t\n]|$)(.*)(?:\n+|$)/;
var ue = / {0,3}#{1,6}(?:[ \t\n]|$)/;
var yt = / {0,3}(?:[*+-]|\d{1,9}[.)])/;
var Ve = "address|article|aside|base|basefont|blockquote|body|caption|center|col|colgroup|dd|details|dialog|dir|div|dl|dt|fieldset|figcaption|figure|footer|form|frame|frameset|h[1-6]|head|header|hr|html|iframe|legend|li|link|main|menu|menuitem|meta|nav|noframes|ol|optgroup|option|p|param|search|section|summary|table|tbody|td|tfoot|th|thead|title|tr|track|ul";
var Je = g(" {0,3}(?:</?(?:tag)(?:[ \\t]+|\\n|/?>)|<(?:(?:script|pre|style|textarea)(?:[\\s>]|$)|!--)|<\\?|<![A-Za-z]|<!\\[CDATA\\[)").replace("tag", Ve).getRegex();
var St = /^(?!bull |blockCode|fences|blockquote|heading|html)((?:.|\n(?![ \t]*\n|listInterrupt|fences|blockquote|heading|hr|html))+?)\n {0,3}(=+|-+)[ \t]*(?:\n+|$)/;
var Re = (a, e, n2 = Pt.listInterruptsParagraph) => g(a).replace("listInterrupt", n2).replace(/bull/g, yt).replace(/blockCode/g, /(?: {4}| {0,3}\t)/).replace(/fences/g, / {0,3}(?:`{3,}(?=[^`\n]*(?:\n|$))|~{3,})/).replace(/blockquote/g, / {0,3}>/).replace(/heading/g, e).replace(/hr/g, / {0,3}(?:(?:-[\t ]*){3,}|(?:_[ \t]*){3,}|(?:\*[ \t]*){3,})(?:\n+|$)/).replace(/html/g, Je).getRegex();
var xt = Re(St, ue);
var cn = /^(?:bull |blockCode)/;
var pn = /^(?:[ \t]*(?:\n|$)|listInterrupt|fences|blockquote|heading|hr|html)/;
var hn = /\n(?:[ \t]*\n|listInterrupt|fences|blockquote|heading|hr|html)/;
var O = { ...Pt, lheadingStartBlocker: Re(cn, ue), lheadingLineInterrupt: Re(pn, ue), lheadingContInterrupt: Re(hn, ue) };
var Ct = /^([^\n]+(?:\n(?!hr|heading|lheading|blockquote|fences|list|html|table|[ \t]+\n)[^\n]+)*)/;
var dn = /^[^\n]+/;
var Ye = /(?!\s*\])(?:\\[\s\S]|[^\[\]\\\n]|\n(?![ \t]*\n))+/;
var fn = g(/^ {0,3}\[(label)\]: *(?:\n[ \t]*)?([^<\s][^\s]*|<(?:\\.|[^\n<>\\])*>)(?:(?: +(?:\n[ \t]*)?| *\n[ \t]*)(title))? *(?:\n+|$)/).replace("label", Ye).replace("title", /(?:"(?:\\[^\n]|\\(?=\n)|[^"\\\n]|\n(?![ \t]*\n))*"|'(?:\\[^\n]|\\(?=\n)|[^'\\\n]|\n(?![ \t]*\n))*'|\((?:\\[^\n]|\\(?=\n)|[^()\\\n]|\n(?![ \t]*\n))*\))/).getRegex();
var gn = g(/^(bull)([ \t][^\n]*?)?(?:\n|$)/).replace(/bull/g, yt).getRegex();
var et = /<!--(?:-?>|[\s\S]*?(?:-->|$))/;
var kn = g("^ {0,3}(?:<(script|pre|style|textarea)(?:[\\s>]|$)[\\s\\S]*?(?:</(?:script|pre|style|textarea)>[^\\n]*\\n*|$)|comment[^\\n]*(\\n+|$)|<(?=\\?)[\\s\\S]*?(?:\\?>[^\\n]*\\n*|$)|<![A-Z][\\s\\S]*?(?:>[^\\n]*\\n*|$)|<!\\[CDATA\\[[\\s\\S]*?(?:\\]\\]>[^\\n]*\\n*|$)|</?(tag)(?:[ \\t]+|\\n|/?>|$)[\\s\\S]*?(?:(?:\\n[ \t]*)+\\n|$)|<(?!(?:script|pre|style|textarea)(?![a-z0-9-]))([a-z][a-z0-9-]*)(?:attribute)*?[ \\t]*/?>(?=[ \\t]*(?:\\n|$))[\\s\\S]*?(?:(?:\\n[ \t]*)+\\n|$)|</[a-z][a-z0-9-]*[ \\t]*>(?=[ \\t]*(?:\\n|$))[\\s\\S]*?(?:(?:\\n[ \t]*)+\\n|$))", "i").replace("comment", et).replace("tag", Ve).replace("attribute", /[ \t]+[a-zA-Z:_][\w.:-]*(?:[ \t]*=[ \t]*"[^"\n]*"|[ \t]*=[ \t]*'[^'\n]*'|[ \t]*=[ \t]*[^\s"'=<>`]+)?/).getRegex();
var Ee = (a, e = ue, n2 = false) => g(Ct).replace("hr", Le).replace("heading", e).replace("|lheading", "").replace(n2 ? "table" : "|table", n2 ? O.tableHeader : "").replace("blockquote", " {0,3}>").replace("fences", " {0,3}(?:`{3,}(?=[^`\\n]*(?:\\n|$))|~~~)[^\\n]*(?:\\n|$)").replace("list", a).replace("html", Je).getRegex();
var It = Ee(O.listInterruptsParagraph);
var _t = Ee(O.listInterruptsParagraph, ue, true);
function Lt(a) {
  return a === _t ? It : a;
}
var tt = / {0,3}(?:[*+-]|\d{1,9}[.)])(?:[ \t]|\n|$)/;
var mn = Ee(tt);
var bt = / {0,3}> ?(?:(?!blank)(paragraph)|[^\n]*)(?:\n|$)/;
var Et = (a) => g(/^(first)(?:next)*/).replace("first", g(bt).replace("blank", /[ \t]*(?:\n|$)| {4}/).getRegex()).replace("next", g(bt).replace("blank", /[ \t]*(?:\n|$)/).getRegex()).replace(/paragraph/g, a).getRegex();
var xn = Et(mn);
var nt = { blockquote: xn, code: an, def: fn, fences: ln, heading: un, hr: Le, html: kn, lheading: xt, lheadingAfterDef: g(xt).replace("(?: {4}| {0,3}\\t)|", "").getRegex(), list: gn, newline: on, paragraph: It, table: ge, text: dn };
var bn = g(/^header(?:\n((?:(?! *\n|hr|heading|blockquote|code|fences|list|html).*(?:\n|$))*)\n*|$)/).replace("header", wt).replace("hr", Le).replace("heading", ue).replace("blockquote", " {0,3}>").replace("code", "(?: {4}| {0,3}\t)[^\\n]").replace("fences", " {0,3}(?:`{3,}(?=[^`\\n]*(?:\\n|$))|~~~)[^\\n]*(?:\\n|$)").replace("list", tt).replace("html", Je).getRegex();
var Rn = { ...nt, table: bn, paragraph: _t };
var At = / {0,3}#{1,6}(?:\s|$)/;
var On = Re(St, At, /bull /);
var Tn = { ...nt, blockquote: Et(Ee(tt, At)), html: g(`^ *(?:comment(?: *\\n|\\s*$)|<(tag)[\\s\\S]+?</\\1>(?: *\\n{2,}|\\s*$)|<tag(?:"[^"]*"|'[^']*'|\\s[^'"/>\\s]*)*?/?>(?: *\\n{2,}|\\s*$))`).replace("comment", et).replace(/tag/g, "(?!(?:a|em|strong|small|s|cite|q|dfn|abbr|data|time|code|var|samp|kbd|sub|sup|i|b|u|mark|ruby|rt|rp|bdi|bdo|span|br|wbr|ins|del|img)\\b)\\w+(?!:|[^\\w\\s@]*@)\\b").getRegex(), def: /^ *\[([^\]]+)\]: *<?([^\s>]+)>?(?: +(["(][^\n]+[")]))? *(?:\n+|$)/, heading: /^(#{1,6})(.*)(?:\n+|$)/, fences: ge, lheading: /^(.+?)\n {0,3}(=+|-+) *(?:\n+|$)/, paragraph: g(Ct).replace("hr", Le).replace("heading", ` *#{1,6} *[^
]`).replace("|table", "").replace("blockquote", " {0,3}>").replace("|fences", "").replace("|list", "").replace("|html", "").replace("lheading", On).getRegex() };
var wn = /^\\([!"#$%&'()*+,\-./:;<=>?@\[\]\\^_`{|}~])/;
var Pn = /^(`+)([^`]|[^`][\s\S]*?[^`])\1(?!`)/;
var $t = /^( {2,}|\\)\n(?!\s*$)[ \t]*/;
var yn = /^(`+|[^`])(?:(?= {2,}\n)|[\s\S]*?(?:(?=[\\<!\[`*_]|\b_|$)|[^ ](?= {2,}\n)))/;
var V = /[\p{P}\p{S}]/u;
var ke = /[\s\p{P}\p{S}]/u;
var me = /[^\s\p{P}\p{S}]/u;
var Sn = g(/^((?![*_])punctSpace)/, "u").replace(/punctSpace/g, ke).getRegex();
var Cn = /[\p{Pi}\p{Ps}"']/u;
var zt = /(?!~)[\p{P}\p{S}]/u;
var In = /(?!~)[\s\p{P}\p{S}]/u;
var _n = /(?:[^\s\p{P}\p{S}]|~)/u;
var Ln = g(/link|precode-code|html/, "g").replace("link", /\[(?:[^\[\]`]|(?<a>`+)[^`]+\k<a>(?!`))*?\]\((?:\\[\s\S]|[^\\\(\)]|\((?:\\[\s\S]|[^\\\(\)])*\))*\)/).replace("precode-", Ke ? "(?<!`)()" : "(^^|[^`])").replace("code", /(?<b>`+)[^`]+\k<b>(?!`)/).replace("html", /<(?! )(?:[^<>]*?>|(?=[^<>]*<))/).getRegex();
var Mt = /^(?:\*+(?:((?!\*)punct)|([^\s*]))?)|^_+(?:((?!_)punct)|([^\s_]))?/;
var En = g(Mt, "u").replace(/punct/g, V).getRegex();
var An = g(Mt, "u").replace(/punct/g, zt).getRegex();
var $n = /^(?:\*+(?:((?!\*)(?!openQuote)punct)|([^\s*]))?)|^_+(?:((?!_)(?!openQuote)punct)|([^\s_]))?/;
var zn = g($n, "u").replace(/openQuote/g, Cn).replace(/punct/g, V).getRegex();
var Bt = "^[^_*]*?__[^_*]*?\\*[^_*]*?(?=__)|[^*]+(?=[^*])|(?!\\*)punct(\\*+)(?=[\\s]|$)|notPunctSpace(\\*+)(?!\\*)(?=punctSpace|$)|(?!\\*)punctSpace(\\*+)(?=notPunctSpace)|[\\s](\\*+)(?!\\*)(?=punct)|(?!\\*)punct(\\*+)(?!\\*)(?=punct)|notPunctSpace(\\*+)(?=notPunctSpace)";
var Mn = g(Bt, "gu").replace(/notPunctSpace/g, me).replace(/punctSpace/g, ke).replace(/punct/g, V).getRegex();
var Bn = g(Bt, "gu").replace(/\(\?=\[\\s\]\|\$\)/g, "(?=~*(?:[\\s]|$))").replace(/\(\?=punctSpace\|\$\)/g, "(?=~*(?:punctSpace|$))").replace(/\(\?=notPunctSpace\)/g, `(?=~*${me.source})`).replace(/\(\?=punct\)/g, "(?=~*punct)").replace(/notPunctSpace/g, _n).replace(/punctSpace/g, In).replace(/punct/g, zt).getRegex();
var Dn = "^[^_*]*?__[^_*]*?\\*[^_*]*?(?=__)|[^*]+(?=[^*])|(?!\\*)punct(\\*+)(?=[\\s]|$)|notPunctSpace(\\*+)(?!\\*)(?=punctSpace|$)|(?!\\*)[\\s](\\*+)(?=notPunctSpace)|[\\s](\\*+)(?!\\*)(?=punct)|(?!\\*)punct(\\*+)(?!\\*)(?=punct)|(?:(?!\\*)punct|notPunctSpace)(\\*+)(?!\\*)(?=notPunctSpace)";
var qn = g(Dn, "gu").replace(/notPunctSpace/g, me).replace(/punctSpace/g, ke).replace(/punct/g, V).getRegex();
var Hn = g("^[^_*]*?\\*\\*[^_*]*?_[^_*]*?(?=\\*\\*)|[^_]+(?=[^_])|(?!_)punct(_+)(?=[\\s]|$)|notPunctSpace(_+)(?!_)(?=punctSpace|$)|(?!_)punctSpace(_+)(?=notPunctSpace)|[\\s](_+)(?!_)(?=punct)|(?!_)punct(_+)(?!_)(?=punct)", "gu").replace(/notPunctSpace/g, me).replace(/punctSpace/g, ke).replace(/punct/g, V).getRegex();
var jn = "^[^_*]*?\\*\\*[^_*]*?_[^_*]*?(?=\\*\\*)|[^_]+(?=[^_])|(?!_)punct(_+)(?=[\\s]|$)|notPunctSpace(_+)(?!_)(?=punctSpace|$)|(?!_)[\\s](_+)(?=notPunctSpace)|[\\s](_+)(?!_)(?=punct)|(?!_)punct(_+)(?!_)(?=punct)|(?:(?!_)punct|notPunctSpace)(_+)(?!_)(?=notPunctSpace)";
var Fn = g(jn, "gu").replace(/notPunctSpace/g, me).replace(/punctSpace/g, ke).replace(/punct/g, V).getRegex();
var Nn = g(/^~~?(?:((?!~)punct)|[^\s~])/, "u").replace(/punct/g, V).getRegex();
var vn = "^[^~]+(?=[^~])|(?!~)punct(~~?)(?=[\\s]|$)|notPunctSpace(~~?)(?!~)(?=punctSpace|$)|(?!~)punctSpace(~~?)(?=notPunctSpace)|[\\s](~~?)(?!~)(?=punct)|(?!~)punct(~~?)(?!~)(?=punct)|notPunctSpace(~~?)(?=notPunctSpace)";
var Zn = g(vn, "gu").replace(/notPunctSpace/g, me).replace(/punctSpace/g, ke).replace(/punct/g, V).getRegex();
var Gn = /\\([!"#$%&'()*+,\-./:;<=>?@\[\]\\^_`{|}~])/g;
var Wn = g(/(`+)(?:[^`]|[^`][\s\S]*?[^`])\1(?!`)|`+|\\(punct)/, "gu").replace(/punct/g, V).getRegex();
var Un = g(/^<(scheme:[^ \x00-\x1f<>]*|email)>/).replace("scheme", /[a-zA-Z][a-zA-Z0-9+.-]{1,31}/).replace("email", /[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+(@)[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+(?![-_])/).getRegex();
var Qn = g(et).replace("(?:-->|$)", "-->").getRegex();
var Kn = g("^comment|^</[a-zA-Z][a-zA-Z0-9-]*\\s*>|^<[a-zA-Z][a-zA-Z0-9-]*(?:attribute)*?\\s*/?>|^<\\?[\\s\\S]*?\\?>|^<![a-zA-Z]+\\s[\\s\\S]*?>|^<!\\[CDATA\\[[\\s\\S]*?\\]\\]>").replace("comment", Qn).replace("attribute", /\s+[a-zA-Z:_][\w.:-]*(?:\s*=\s*"[^"]*"|\s*=\s*'[^']*'|\s*=\s*[^\s"'=<>`]+)?/).getRegex();
var Dt = /\[(?:\\[\s\S]|[^\[\]\\])*\]/;
var _e = g(/(?:\[(?:brackets|\\[\s\S]|[^\[\]\\])*\]|\\[\s\S]|`+(?!`)[^`]*?`+(?!`)|``+(?=\])|[^\[\]\\`])*?/).replace("brackets", Dt).getRegex();
var Ae = /\\[^ \t\n\x00-\x1f]|\\(?=[ \t\n])|[^ \t\n\x00-\x1f\\()]/;
var Xn = g(/\((?:char)*\)/).replace("char", Ae).getRegex();
var Vn = g(/\((?:char|p1)*\)/).replace("char", Ae).replace("p1", Xn).getRegex();
var Jn = g(/\((?:char|p2)*\)/).replace("char", Ae).replace("p2", Vn).getRegex();
var Yn = g(/(?!<)(?:char|p3)+/).replace("char", Ae).replace("p3", Jn).getRegex();
var er = g(/^!?\[(label)\]\([ \t\n]*(href)(?:(?:[ \t]+(?:\n[ \t]*)?|\n[ \t]*)(title))?[ \t\n]*\)/).replace("label", _e).replace("href", g(/<(?:\\.|[^\n<>\\])*>|bareHref|(?=\))/).replace("bareHref", Yn).getRegex()).replace("title", /"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|\((?:\\[\s\S]|[^()\\])*\)/).getRegex();
var tr = g(/^!?\[(label)\]\[(ref)\]/).replace("label", _e).replace("ref", Ye).getRegex();
var nr = g(/^!?\[(ref)\](?:\[\])?/).replace("ref", Ye).getRegex();
var Rt = /(?!\s*\])(?:\\[\s\S]|[^\[\]\\]){1,999}/;
var rr = g(/(?:[^\[\]\\`]*(?:\[(?:brackets|\\[\s\S]|[^\[\]\\])*\]|\\[\s\S]|`+(?!`)[^`]*?`+(?!`)|``+(?=\]))){0,999}?[^\[\]\\`]*?/).replace("brackets", Dt).getRegex();
var sr = g("reflink|nolink(?!\\()", "g").replace("reflink", g(/^!?\[(label)\]\[(ref)\]/).replace("label", rr).replace("ref", Rt).getRegex()).replace("nolink", g(/^!?\[(ref)\](?:\[\])?/).replace("ref", Rt).getRegex()).getRegex();
var rt = /[hH][tT][tT][pP][sS]?|[fF][tT][pP]/;
var qt = /[a-zA-Z0-9-_]+(?:\.[a-zA-Z0-9-_]*[a-zA-Z0-9])+(?![\w-])/;
var Ht = g(/[A-Za-z0-9._+-]+@domain/).replace("domain", qt).getRegex();
var ir = g(/(?:mailto:email|xmpp:email(?:\/[A-Za-z0-9@.]+)?)/).replace(/email/g, Ht).getRegex();
var st = { anyPunctuation: Gn, anyPunctuationOutsideCode: Wn, autolink: Un, blockSkip: Ln, br: $t, code: Pn, del: ge, delLDelim: ge, delRDelim: ge, emStrongLDelim: En, emStrongRDelimAst: Mn, emStrongRDelimUnd: Hn, escape: wn, link: er, nolink: nr, punctuation: Sn, reflink: tr, reflinkSearch: sr, tag: Kn, text: yn, url: ge };
var or = { ...st, emStrongLDelim: zn, emStrongRDelimAst: qn, emStrongRDelimUnd: Fn, link: g(/^!?\[(label)\]\((.*?)\)/).replace("label", _e).getRegex(), reflink: g(/^!?\[(label)\]\s*\[([^\]]*)\]/).replace("label", _e).getRegex() };
function jt(a) {
  return g(/^(?:emailHead[^a-zA-Z0-9](?=emailProtocol)|(`+|~+|[^`~])(?:(?=[`~])|(?= {2,}\n)|emailAhead[\s\S]*?(?:(?=[\\<!\[`*~_]|\b_|protocolStart(?:protocol):\/\/|wwwStart|$)|[^ ](?= {2,}\n)|[^a-zA-Z0-9](?=emailProtocol)emailTail)))/).replace("emailHead", a ? /[A-Za-z0-9.+-]+(?=@)|/ : "").replace("emailAhead", a ? /(?=[a-zA-Z0-9.!#$%&'*+\/=?_`{\|}~-]+@)|/ : "").replace("emailTail", a ? /|[^a-zA-Z0-9.!#$%&'*+\/=?_`{\|}~-](?=[a-zA-Z0-9.!#$%&'*+\/=?_`{\|}~-]+@)/ : "").replace("protocolStart", Ke ? "(?<![a-zA-Z])" : "").replace("protocol", rt).replace(/emailProtocol/g, /(?:mailto|xmpp):/).replace("wwwStart", Ke ? "(?<![^\\s*_~(])www\\." : "www\\.").getRegex();
}
function Ft(a) {
  return g(a).replace("\\b_", "\\b_| {2,}\\n").replace(/\{2,\}/g, "*").getRegex();
}
var Oe = { ...st, emStrongRDelimAst: Bn, emStrongLDelim: An, delLDelim: Nn, delRDelim: Zn, url: g(/^emailProtocol|^((?:protocol):\/\/|www\.)(?:[a-zA-Z0-9\-]+\.?)+[^\s<]*|^email/).replace("emailProtocol", ir).replace("protocol", rt).replace("email", g(Ht).replace("@", "(@)").getRegex()).getRegex(), del: /^(~~?)(?=[^\s~])((?:\\[\s\S]|[^\\])*?(?:\\[\s\S]|[^\s~\\]))\1(?=[^~]|$)/, text: jt(true) };
var Nt = { ...Oe, br: g($t).replace("{2,}", "*").getRegex(), text: Ft(Oe.text) };
var Xe = { bare: g(/(^|[^A-Za-z0-9._+-])[A-Za-z0-9._+-]+(?=@domain)/, "g").replace("domain", qt).getRegex(), urlStart: g(/^(?:(?:protocol):\/\/|www\.[a-zA-Z0-9-]|(?:mailto|xmpp):)/).replace("protocol", rt).getRegex(), text: jt(false) };
var ar = { ...Xe, text: Ft(Xe.text) };
function vt(a) {
  if (a.url === Oe.url) {
    if (a.text === Oe.text)
      return Xe;
    if (a.text === Nt.text)
      return ar;
  }
}
var Te = { normal: nt, gfm: Rn, pedantic: Tn };
var J = { normal: st, gfm: Oe, breaks: Nt, pedantic: or };
var lr = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
var Zt = (a) => lr[a];
function D(a, e) {
  if (e) {
    if (O.escapeTest.test(a))
      return a.replace(O.escapeReplace, Zt);
  } else if (O.escapeTestNoEncode.test(a))
    return a.replace(O.escapeReplaceNoEncode, Zt);
  return a;
}
function Wt(a) {
  return O.numericCharacterReference.test(a) ? a.replace(O.numericCharacterReferenceOrAmpersand, (e, n2, t) => {
    if (n2 === undefined && t === undefined)
      return "&amp;";
    let s = n2 === undefined ? Number.parseInt(t, 16) : Number.parseInt(n2, 10);
    return s === 0 || s > 1114111 || s >= 55296 && s <= 57343 ? "\uFFFD" : s === 38 ? "&amp;" : String.fromCodePoint(s);
  }) : a;
}
function it(a) {
  try {
    a = encodeURI(a).replace(O.percentDecode, "%");
  } catch {
    return null;
  }
  return a;
}
function $e(a, e) {
  let t = a.replace(O.findPipe, (s, r, i) => {
    let o = r;
    for (;i[o - 1] === "\\"; )
      o--;
    return (r - o) % 2 ? "|" : " |";
  }).split(O.splitPipe);
  if (O.tableContent.test(t[0]) || t.shift(), t.length > 0 && !O.tableContent.test(t[t.length - 1]) && t.pop(), e)
    for (t.length > e && (t.length = e);t.length < e; )
      t.push("");
  for (let s = 0;s < t.length; s++) {
    let r = t[s], i = r.search(O.tableContent);
    if (i === -1) {
      t[s] = "";
      continue;
    }
    let o = r.length;
    for (;!O.tableContent.test(r[o - 1]); )
      o--;
    t[s] = r.slice(i, o).replace(O.slashPipe, "|");
  }
  return t;
}
function Q(a, e) {
  let n2 = a.length;
  for (;n2 > 0 && a[n2 - 1] === e; )
    n2--;
  return a.slice(0, n2);
}
function ze(a) {
  let e = a.length;
  for (;e > 0; ) {
    let n2 = a.charCodeAt(e - 1);
    if (n2 !== 32 && n2 !== 9 && n2 !== 10)
      break;
    e--;
  }
  return a.slice(0, e);
}
function ot(a) {
  let e = a.split(`
`), n2 = e.length - 1;
  for (;n2 >= 0 && O.blankLine.test(e[n2]); )
    n2--;
  return e.length - n2 <= 2 ? a : e.slice(0, n2 + 1).join(`
`);
}
function xe(a, e = false) {
  let n2 = e ? O.multipleSpaceGlobal : O.multipleSpaceTabGlobal, t = a.trim().replace(n2, " ").toLowerCase();
  return t.includes("\u0131") ? t.split("\u0131").map((s) => s.toUpperCase().toLowerCase()).join("\u0131") : t.toUpperCase().toLowerCase();
}
function at(a, e) {
  if (a.indexOf(e[0]) === -1 && a.indexOf(e[1]) === -1)
    return -1;
  let n2 = 0;
  for (let t = 0;t < a.length; t++)
    if (a[t] === "\\")
      t++;
    else if (a[t] === e[0])
      n2++;
    else if (a[t] === e[1] && (n2--, n2 < 0))
      return t;
  return n2 > 0 ? -2 : -1;
}
var ur = `?!.,:*_'"~`;
function cr(a) {
  return a >= 48 && a <= 57 || a >= 65 && a <= 90 || a >= 97 && a <= 122;
}
function Ut(a) {
  let e = a.length, n2;
  for (;e > 0; ) {
    let t = a[e - 1];
    if (t === ")") {
      if (n2 === undefined) {
        n2 = 0;
        for (let s = 0;s < e; s++)
          a[s] === "(" ? n2-- : a[s] === ")" && n2++;
      }
      if (n2 <= 0)
        break;
      n2--, e--;
    } else if (t === ";") {
      let s = e - 2;
      for (;s >= 0 && cr(a.charCodeAt(s)); )
        s--;
      e = s >= 0 && s < e - 2 && a[s] === "&" ? s : e - 1;
    } else if (ur.includes(t))
      e--;
    else
      break;
  }
  return e;
}
var te = new WeakMap;
function lt(a) {
  let e = { "*": -1, _: -1 }, n2 = -1, t = a.length;
  for (let s = 0;s < t; s++) {
    let r = a[s];
    if (r !== "*" && r !== "_" && r !== "~")
      continue;
    let i = s === 0 ? `
` : a[s - 1], o = s + 1;
    for (;o < t && a[o] === r; )
      o++;
    i !== " " && i !== "\t" && i !== `
` && i !== "\r" && i !== "\f" && (r === "~" ? n2 = s : e[r] = s), s = o - 1;
  }
  return { maskedSrc: a, lastPossibleEmStrongCloserIndex: e, lastPossibleDelCloserIndex: n2 };
}
function Gt(a) {
  let e = { "*": [], _: [] }, n2 = { "*": [], _: [] }, t = a.length;
  for (let r = 0;r < t; r++) {
    let i = a[r];
    if (i !== "*" && i !== "_")
      continue;
    let o = r === 0 ? `
` : a[r - 1], u = r + 1;
    for (;u < t && a[u] === i; )
      u++;
    o !== " " && o !== "\t" && o !== `
` && o !== "\r" && o !== "\f" && (e[i].push(r), n2[i].push(u - r)), r = u - 1;
  }
  let s = { "*": [], _: [] };
  for (let r of ["*", "_"]) {
    let i = n2[r], o = new Array(i.length), u = 0;
    for (let c = i.length - 1;c >= 0; c--)
      u += i[c], o[c] = u;
    s[r] = o;
  }
  return { closerRunStarts: e, closerCharSuffix: s };
}
function Qt(a, e, n2) {
  let t = e === undefined ? {} : lt(e);
  n2 && (t.tag = n2);
  let s = te.get(a);
  s ? s.push(t) : te.set(a, [t]);
}
function Kt(a) {
  let e = te.get(a);
  e && (e.pop(), e.length === 0 && te.delete(a));
}
function Me(a, e, n2) {
  let t = te.get(a)?.at(-1);
  return t?.maskedSrc === e ? t.lastPossibleEmStrongCloserIndex[n2] : lt(e).lastPossibleEmStrongCloserIndex[n2];
}
function Xt(a, e, n2, t) {
  let s = te.get(a)?.at(-1), r;
  s && s.maskedSrc === e ? (s.closerRunIndex || (s.closerRunIndex = Gt(e)), r = s.closerRunIndex) : r = Gt(e);
  let i = r.closerRunStarts[n2], o = 0, u = i.length;
  for (;o < u; ) {
    let c = o + u >>> 1;
    i[c] < t ? o = c + 1 : u = c;
  }
  return o < i.length ? r.closerCharSuffix[n2][o] : 0;
}
function Be(a, e) {
  let n2 = te.get(a)?.at(-1);
  return n2?.maskedSrc === e ? n2.lastPossibleDelCloserIndex : lt(e).lastPossibleDelCloserIndex;
}
function ut(a, e) {
  let n2 = te.get(a)?.at(-1)?.tag;
  return n2 && n2.currentSrc === e ? n2 : undefined;
}
function we(a, e) {
  let n2 = a.lastGt ??= a.src.lastIndexOf(">");
  if (n2 <= e)
    return false;
  let t = a.src, s = t.charCodeAt(e + 1);
  return s === 63 ? (a.lastPiEnd ??= t.lastIndexOf("?>")) >= e + 2 : s === 33 ? t.charCodeAt(e + 2) === 45 && t.charCodeAt(e + 3) === 45 ? (a.lastCommentEnd ??= t.lastIndexOf("-->")) >= e + 2 : t.startsWith("<![CDATA[", e) ? (a.lastCdataEnd ??= t.lastIndexOf("]]>")) >= e + 9 : n2 >= e + 3 : true;
}
function De(a, e = 0) {
  let n2 = e, t = "";
  for (let s of a)
    if (s === "\t") {
      let r = 4 - n2 % 4;
      t += " ".repeat(r), n2 += r;
    } else
      t += s, n2++;
  return t;
}
function ct(a, e, n2) {
  let t = n2.blockquoteFenceClose.exec(a)?.[1];
  return t && t[0] === e[0] && t.length >= e.length;
}
function Vt(a, e) {
  let n2 = 0, t = 0;
  for (;a[t] === " " || a[t] === "\t"; ) {
    let s = a[t] === "\t" ? 4 - n2 % 4 : 1;
    if (n2 + s > e)
      return n2 < e ? " ".repeat(n2 + s - e) + a.slice(t + 1) : a.slice(t);
    n2 += s, t++;
  }
  return a.slice(t);
}
function Jt(a) {
  let e = "", n2 = 0;
  for (let t = 0;t < a.length; t++) {
    let s = a[t], r = "", i = 0, o = 0, u = 0, c = 0, l = 0;
    for (;l < s.length && u < c + 4; l++)
      if (s[l] === " " || s[l] === "\t")
        u += s[l] === " " ? 1 : 4 - u % 4;
      else if (s[l] === ">" && (!e || i < n2))
        r += " ".repeat(u - r.length) + ">", u++, i++, o = l + 1, c = u + +(s[o] === " " || s[o] === "\t");
      else
        break;
    i !== n2 && (e = "");
    let h = i ? r + " ".repeat(u - r.length) + s.slice(l) : s, p = h.slice(c);
    if (e) {
      if (!ct(p, e, O)) {
        s[o] === "\t" && r.length % 4 !== 3 && (r += " ".repeat(4 - r.length % 4), o++), a[t] = r + s.slice(o);
        continue;
      }
      e = "";
    } else {
      if (O.blockquoteListItemStart.test(p))
        break;
      e = O.blockquoteFenceOpen.exec(p)?.[1] ?? "", n2 = i;
    }
    a[t] = h;
  }
}
var Ne = J.normal.tag;
var ht = J.normal.autolink;
function pr(a, e) {
  let n2 = "";
  for (let t = 0;t < a.length; t++) {
    if (a[t] === "`") {
      let s = e.inline.code.exec(a.slice(t));
      if (s) {
        n2 += s[0], t += s[0].length - 1;
        continue;
      }
    }
    if (a[t] === "\\" && (a[t + 1] === "[" || a[t + 1] === "]")) {
      n2 += a[t + 1], t++;
      continue;
    }
    n2 += a[t];
  }
  return n2;
}
function Yt(a, e, n2, t, s) {
  let r = e.href, i = e.title || null, o = pr(a[1], s), u = a[0].charAt(0) === "!", c = t.state.inLink, l = t.state.linkEmitted, h = t.state.inRawBlock;
  t.state.inLink = true, t.state.linkEmitted = false;
  let p = t.inlineTokens(a[1]), f = t.state.linkEmitted;
  if (t.state.linkEmitted = l, t.state.inLink = c, !u) {
    if (f) {
      t.state.inRawBlock = h;
      return;
    }
    t.state.linkEmitted = true;
  }
  return { type: u ? "image" : "link", raw: n2, href: r, title: i, text: o, tokens: p };
}
function hr(a, e, n2, t) {
  let s = n2.other.indentCodeCompensation.exec(a);
  if (s === null)
    return e;
  let r = s[1].length;
  return e.split(`
`).map((i) => {
    let o = n2.other.beginningSpace.exec(i);
    if (o === null)
      return i;
    let [u] = o, c = u.indexOf("\t");
    if (c !== -1 && c < r) {
      if (t)
        return " ".repeat(4 - r) + i.slice(c + 1);
      if (a[r] === "~")
        return i;
    }
    return i.slice(Math.min(u.length, r));
  }).join(`
`);
}
function qe(a, e, n2) {
  return a.includes("\t") ? a.replace(n2.leadingSpaceTab, (t) => De(t, e)) : a;
}
function He(a) {
  let e = a.indexOf(`
`);
  return e < 0 ? a : a.slice(0, e);
}
function en(a, e, n2) {
  let t = e.listTextInterrupt.exec(a);
  return !t || n2 && t[0] === "|";
}
function tn(a, e, { other: n2 }) {
  if (a === "?")
    return a;
  if (a)
    return ct(e, a, n2) ? "" : a;
  let t = 0;
  for (;t < 3 && e[t] === " "; )
    t++;
  return e[t] === "<" || e[t] === ">" || n2.blockquoteListItemStart.test(e) ? "?" : e[t] !== "`" && e[t] !== "~" ? "" : n2.blockquoteFenceOpen.exec(e)?.[1] ?? "";
}
function dr(a, e, n2, t, s) {
  let r = n2.split(`
`), i = 0, o = 0;
  for (let u of a) {
    if (!e.startsWith(u.raw, i))
      return;
    let c = o, l = u.raw.split(`
`);
    if (i += u.raw.length, o += l.length - 1, u.type !== "code" || u.codeBlockStyle === "indented")
      continue;
    let h = l.at(-1) ? l : l.slice(0, -1), p = s.blockquoteFenceOpen.exec(h[0])?.[1], f = s.blockquoteFenceClose.exec(h.at(-1))?.[1];
    if (!p)
      continue;
    let d = s.indentCodeCompensation.exec(u.raw)?.[1].length ?? 0, P = r.slice(c + 1, c + h.length - (f?.[0] === p[0] && f.length >= p.length ? 1 : 0));
    if (!P.some((L) => L.includes("\t")))
      continue;
    let x = P.map((L) => Vt(L, t + d)).join(`
`);
    u.text = !x || x.endsWith(`
`) ? x + `
` : x;
  }
}
function nn(a, e, n2) {
  let t = a, s;
  for (;!e.test(t) && (s = n2.other.nestedBlockMarker.exec(t)); )
    t = t.slice(s[0].length);
  return t;
}
function rn(a, e, n2, t, s) {
  if (!e.includes("<"))
    return false;
  let r = t.inline.tag === Ne, i = t.inline.autolink === ht, o = r || i ? ut(s, a) ?? { src: a, currentSrc: a } : undefined, u = o ? o.src.length - a.length : 0, c = o ? o.lastGt ??= o.src.lastIndexOf(">") : 0;
  if (r && i && c <= u + n2)
    return false;
  for (let l = 0;l < e.length; l++) {
    if (e[l] === "\\") {
      l++;
      continue;
    }
    if (e[l] === "`") {
      let d = t.inline.code.exec(e.slice(l));
      if (d) {
        l += d[0].length - 1;
        continue;
      }
    }
    if (e[l] !== "<")
      continue;
    let h = u + n2 + l;
    if (r && i && c <= h)
      return false;
    let p = a.slice(n2 + l), f = (!r || we(o, h) ? t.inline.tag.exec(p) : null) || (!i || c > h ? t.inline.autolink.exec(p) : null);
    if (f) {
      if (f[0].length > e.length - l)
        return true;
      l += f[0].length - 1;
    }
  }
  return false;
}
function pt(a) {
  if (!a)
    return false;
  let e = a.length - 1;
  for (;e >= 0 && a[e].type === "space"; ) {
    if (a[e].raw.includes(`
`))
      return false;
    e--;
  }
  let n2 = a[e];
  return !n2 || n2.raw.endsWith(`
`) ? false : n2.type === "paragraph" || n2.type === "text" || n2.type === "def" ? true : n2.type === "list" ? pt(n2.items.at(-1)?.tokens) : n2.type === "blockquote" ? pt(n2.tokens) : false;
}
function je(a, e) {
  return e?.lineColumn?.(a.length - a.indexOf(`
`) - 1) === -1;
}
function Fe(a, e) {
  if (!a || !e.other.tableDelimiter.test(a[2]))
    return;
  let n2 = $e(a[1]), t = $e(a[2]);
  if (n2.length === t.length)
    return [n2, t];
}
var fr = new Set(["code", "heading", "hr", "html", "table"]);
var w = class a {
  options;
  rules;
  lexer;
  constructor(e) {
    this.options = e || j;
  }
  space(e) {
    let n2 = this.rules.block.newline.exec(e);
    if (n2 && n2[0].length > 0)
      return { type: "space", raw: n2[0] };
  }
  code(e) {
    let n2 = this.lexer?.state.lastToken?.type;
    if (!this.options.pedantic && (n2 === "def" || this.options.gfm && (n2 === "paragraph" || n2 === "text")))
      return;
    let t = this.rules.block.code.exec(e);
    if (t) {
      let s = this.options.pedantic ? t[0] : ot(t[0]), r = s.replace(this.rules.other.codeRemoveIndent, "");
      return { type: "code", raw: s, codeBlockStyle: "indented", text: r };
    }
  }
  fences(e) {
    let n2 = this.rules.block.fences.exec(e);
    if (n2) {
      let t = n2[0], s = hr(t, n2[3] || "", this.rules, this.lexer.state.top && !this.lexer.state.inBlockquote);
      n2[3] !== undefined && (s === "" || s.endsWith(`
`)) && (s += `
`);
      let r = n2[2];
      if (r) {
        let i = 0, o = r.length;
        for (;i < o && (r[i] === " " || r[i] === "\t"); )
          i++;
        for (;o > i && (r[o - 1] === " " || r[o - 1] === "\t"); )
          o--;
        r = r.slice(i, o).replace(this.rules.inline.anyPunctuation, "$1");
      }
      return { type: "code", raw: t, lang: r, text: s };
    }
  }
  heading(e) {
    let n2 = this.rules.block.heading.exec(e);
    if (n2) {
      let t = n2[2].trim();
      if (this.rules.other.endingHash.test(t)) {
        let s = Q(t, "#");
        (this.options.pedantic || !s || this.rules.other.endingSpaceTabChar.test(s)) && (t = s.trim());
      }
      return { type: "heading", raw: Q(n2[0], `
`), depth: n2[1].length, text: t, tokens: this.lexer.inline(t) };
    }
  }
  hr(e) {
    let n2 = this.rules.block.hr.exec(e);
    if (n2)
      return { type: "hr", raw: Q(n2[0], `
`) };
  }
  blockquote(e) {
    let n2 = this.rules.block.blockquote.exec(e);
    if (n2) {
      let t = Q(n2[0], `
`).split(`
`), s = t.length, r = [], i = [], { pedantic: o, gfm: u } = this.options, c = u && !o, { state: l } = this.lexer, { other: h } = this.rules, { top: p, lineColumn: f, inBlockquote: d, lastToken: P } = l, x = n2[0].includes("\t"), L = f && x ? new Map : undefined, $ = 0, k = 0, E = 0, m, z = "";
      l.inBlockquote = true, l.lineColumn = L && ((b) => L.get($ - 1 - b) ?? 0);
      try {
        for (;k < s; ) {
          let b = m ? s : k;
          for (;b < s && !h.blockquoteStart.test(t[b]) && !(b > k && c && h.tableDelimiterRow.test(t[b])); )
            b++;
          for (;b < s && h.blockquoteStart.test(t[b]); )
            b++;
          let R = t.slice(k, b);
          x && !m && p && !d && Jt(R);
          let S = E;
          for (let I = 0;I < R.length; I++) {
            let y = R[I];
            if (y[0] === ">" || h.blockquoteStart.test(y)) {
              let T = y.indexOf(">") + 1;
              y = y.slice(T);
              let F = y[0] === " " || y[0] === "\t";
              if (x) {
                let A = (f?.(e.length - S) ?? 0) + T;
                y[0] === "\t" && m?.type !== "blockquote" && (y = qe(y, A, h)), L?.set($, A + Number(F));
              }
              F && (y = y.slice(1));
            } else
              !m && I && h.listSetextUnderline.test(y) ? y = "    " + y.trimStart() : m?.type === "list" && c && h.tableDelimiterRow.test(y) && (y = y.trimStart());
            S += t[k + I].length + 1, $ += y.length + 1, R[I] = y;
          }
          let M = R.join(`
`);
          if (m) {
            let I = m.raw + z, y = I + `
` + M;
            l.lastToken = i.at(-1), l.top = p;
            let T = this[m.type](y);
            i.push(T);
            let F = T.raw.slice(I.length).split(`
`).length - 1;
            if (m.type === "blockquote") {
              y.slice(T.raw.length) === `
` && (F = R.length);
              let A = r.pop();
              r.push(A.slice(0, Math.max(0, A.length - z.length - m.text.length)) + T.text);
            }
            for (let A = 0;A < F; A++) {
              let pe = t[k++];
              E += pe.length + 1, m.type === "list" && r.push(h.blockquoteStart.test(pe) ? R[A] : pe);
            }
            if (m = undefined, k === s || !h.blockquoteStart.test(t[k]))
              break;
            continue;
          }
          if (k = b, E = S, r.push(M), l.top = true, l.lastToken = P, this.lexer.blockTokens(M, i, true), b === s)
            break;
          let C = i.length - 1;
          if (z = "", !o)
            for (;i[C]?.type === "space"; )
              z = i[C--].raw + z;
          let G = i[C]?.type;
          if (fr.has(G) || G === "list" && !o && !pt(i[C].items.at(-1)?.tokens))
            break;
          (G === "blockquote" || G === "list") && (m = i[C], i.length = C);
        }
      } finally {
        l.lineColumn = f, l.top = p, l.inBlockquote = d, l.lastToken = P;
      }
      return { type: "blockquote", raw: e.slice(0, E - 1), tokens: i, text: r.join(`
`) };
    }
  }
  list(e) {
    let { block: n2, other: t } = this.rules, s = n2.list.exec(e);
    if (s) {
      let { state: r, inlineQueue: i } = this.lexer, { pedantic: o, gfm: u } = this.options, c = u && !o;
      if (!o && r.lastToken?.type === "text" && !t.listInterruptsParagraph.test(e))
        return;
      let l = e, h = s[1].trim(), p = h.length > 1, f = { type: "list", raw: "", ordered: p, start: p ? +h.slice(0, -1) : "", loose: false, items: [] }, d = t.listItemRegex(p ? "\\d{1,9}\\" + h.slice(-1) : o ? "[*+-]" : "\\" + h), { lineColumn: P, top: x } = r, L = [], $ = false, k = !this.options.pedantic && this.fences === a.prototype.fences && !this.options.extensions?.block?.length, E = [];
      for (;e && (s = d.exec(e)) && !n2.hr.test(e); ) {
        let b = "", R, S = P?.(e.length) ?? 0, M = e;
        e = e.slice(s[0].length);
        let C = He(s[2]), G = s[1].length, I = o ? De(C, G) : qe(C, S + G, t), y = t.blankLine.test(I), T = y ? He(e) : "", F = y ? 1 : I.search(t.nonSpaceChar);
        F > 4 && (F = 1);
        let A = o ? 2 : G + F;
        if (o ? b = I.replace(t.leadingSpaceTab, "") : y || (I = I.slice(F), b = I), y && t.blankLine.test(T))
          do
            e = e.slice(T.length + 1), T = He(e);
          while (e && t.blankLine.test(T));
        else if (e) {
          let he = t.nextBulletRegex(A), de = t.hrRegex(A), gt = t.fencesBeginRegex(A), kt = (o ? t.pedanticHeadingBeginRegex : t.headingBeginRegex)(A), mt = t.htmlBeginRegex(A), sn = t.blockquoteBeginRegex(A), re = false, B = o ? -2 : -1, be = 0, ye = 0, Se = "";
          for (;e; ) {
            let ve = He(e);
            if (T = o ? ve.replace(t.listReplaceNesting, "  ") : ve, he.test(T) || sn.test(T) || gt.test(T) || kt.test(T) || mt.test(T) || de.test(T))
              break;
            let se = o ? T : qe(T, 0, t);
            if (se.search(t.nonSpaceChar) >= A || t.blankLine.test(T))
              b += `
` + se.slice(A), re = false;
            else {
              if (y)
                break;
              let ee = c && t.tableDelimiterRow.test(T);
              if (!o && !re) {
                let N = false, W = "";
                for (let v of b.slice(ye).split(`
`)) {
                  if (Se = tn(Se, v, this.rules), B === -2)
                    continue;
                  let oe = v.search(t.nonSpaceChar);
                  if (ye += v.length + 1, W && (oe < 0 || oe >= B)) {
                    W = tn(W, v.slice(B), this.rules);
                    continue;
                  }
                  if (W = "", ee && oe < 0 && B > 0 && !be) {
                    N = true;
                    continue;
                  }
                  if (N && oe >= B + 4)
                    continue;
                  if (N = false, B >= 0 && oe >= 0) {
                    let U = v.slice(oe);
                    if (oe >= B + 4 || en(U, t, ee) || ee && t.blockquoteListItemStart.test(U) && !t.listInterruptsParagraph.test(U))
                      continue;
                  }
                  B = -1;
                  let X = ee ? De(v, S + A) : v, ae = X.includes("\t") ? X : nn(X, de, this.rules), Ce = ae.search(t.nonSpaceChar);
                  if (Ce < 0)
                    continue;
                  let Ie = ae.slice(Ce);
                  if (Ce < 4 && en(Ie, t, ee)) {
                    B = X.length - Ie.length;
                    let U = X.indexOf(">");
                    ee && U >= 0 && U < B && (B = U), be = ae === X ? B + 4 : 0;
                  } else if (ee && ae !== X && !t.blockquoteStart.test(X)) {
                    if (Ie[0] === "<") {
                      let U = ae + b.slice(ye - 1);
                      n2.html.exec(U)?.[0] === U && (W = "?");
                    } else
                      W = t.blockquoteFenceOpen.exec(ae)?.[1] ?? "";
                    B = X.length - ae.length, be = 0, N = true;
                  } else
                    Ce < 4 && "`~<".includes(Ie[0]) && (B = -2);
                }
                if (W || Se && Se !== "?")
                  break;
                N && (B = -1);
              }
              let ie = I;
              if (!o && !b.includes(`
`) && !I.includes("\t") && (ie = nn(I, de, this.rules), t.blankLine.test(ie)))
                break;
              let Ze = !re && ie.replace(t.tabCharGlobal, "    ").search(t.nonSpaceChar) >= 4;
              if (!re) {
                if (Ze && B < 0 || gt.test(ie) || kt.test(ie) || mt.test(ie) || de.test(ie))
                  break;
                if (!o) {
                  let N = I.replace(t.nestedContainerMarkers, "");
                  if (n2.fences.test(N) || n2.heading.test(N) || n2.hr.test(N))
                    break;
                }
              }
              let Ge = !o && t.listSetextUnderline.test(T) && (Ze || re || !T.includes("\t") && n2.lheading.test(`${I}
${T}`)) ? " ".repeat(Ze ? be : B >= 0 && !be ? 0 : 4) + T.trimStart() : T;
              ee && ((R ??= new Set).add(b.length + 1), Ge = T.trimStart());
              let We = !o && !re && se.startsWith("    ") ? n2.list.exec(I) : null;
              if (We?.[2]) {
                let N = We[1].length, W = qe(We[2], N, t), v = W.search(t.nonSpaceChar);
                v > 0 && v <= 4 && !t.nestedBlockMarker.test(W.slice(v)) && se.search(t.nonSpaceChar) >= N + v && t.listInterruptsParagraph.test(se.slice(N + v)) && (Ge = `    ${se}`);
              }
              b += `
` + Ge, ye = b.length + 1, re = true;
            }
            y = t.blankLine.test(T), e = e.slice(ve.length + 1), I = se.slice(A);
          }
        }
        let pe = M.slice(0, M.length - e.length);
        if (f.loose || (f.loose = $, $ = t.doubleBlankLine.test(pe)), R || c && b.includes("\t") && b.split(`
`).some((he) => t.tableDelimiterRow.test(he.trimStart().replace(t.nestedContainerMarkers, "")))) {
          let he = f.items.length;
          L[he] = (de) => R?.has(f.items[he].text.length - de) ? -1 : S + A;
        }
        f.items.push({ type: "list_item", raw: pe, task: !!u && t.listIsTask.test(b), loose: false, text: b, tokens: [] }), k && E.push(A);
      }
      let m = f.items.at(-1);
      if (m)
        m.raw = ze(m.raw), m.text = ze(m.text);
      else
        return;
      f.raw = ze(l.slice(0, l.length - e.length));
      let z = [];
      for (let b = 0;b < f.items.length; b++) {
        let R = f.items[b];
        r.top = false, z.push(i.length), r.lineColumn = L[b];
        try {
          R.tokens = this.lexer.blockTokens(R.text, []);
        } finally {
          r.lineColumn = P, r.top = x;
        }
        if (k && R.raw.includes("\t") && R.tokens.some((S) => S.type === "code") && dr(R.tokens, R.text, R.raw, E[b], t), !f.loose) {
          for (let S of R.tokens)
            if (S.type === "space" && t.anyLine.test(S.raw)) {
              f.loose = true;
              break;
            }
        }
      }
      for (let b = 0;b < f.items.length; b++) {
        let R = f.items[b], S = R.tokens[0];
        if (R.task && (S?.type === "text" || S?.type === "paragraph")) {
          R.text = R.text.replace(t.listReplaceTask, ""), S.raw = S.raw.replace(t.listReplaceTask, ""), S.text = S.text.replace(t.listReplaceTask, "");
          for (let C = z[b];C < i.length; C++)
            if (i[C].tokens === S.tokens) {
              i[C].src = i[C].src.replace(t.listReplaceTask, "");
              break;
            }
          let M = t.listTaskCheckbox.exec(R.raw);
          if (M) {
            let C = { type: "checkbox", raw: M[0] + " ", checked: M[0][1] === "x" || M[0][1] === "X" };
            R.checked = C.checked, f.loose ? S.tokens ? (S.raw = C.raw + S.raw, S.text = C.raw + S.text, S.tokens.unshift(C)) : R.tokens.unshift({ type: "paragraph", raw: C.raw, text: C.raw, tokens: [C] }) : R.tokens.unshift(C);
          }
        } else
          R.task && (R.task = false);
        if (f.loose) {
          R.loose = true;
          for (let M of R.tokens)
            M.type === "text" && (M.type = "paragraph");
        }
      }
      return f;
    }
  }
  html(e) {
    let n2 = this.rules.block.html.exec(e);
    if (n2) {
      let t = this.lexer.state.lastToken?.type;
      if (!this.options.pedantic && (t === "paragraph" || t === "text") && !this.rules.other.htmlBeginRegex(4).test(e))
        return;
      let s = ot(n2[0]);
      return { type: "html", block: true, raw: s, pre: n2[1] === "pre" || n2[1] === "script" || n2[1] === "style", text: s };
    }
  }
  def(e) {
    let n2 = this.rules.block.def.exec(e);
    if (n2) {
      if (!this.rules.other.startAngleBracket.test(n2[2]) && at(n2[2], "()") !== -1)
        return;
      let t = xe(n2[1], this.options.pedantic), s = n2[2] ? n2[2].replace(this.rules.other.hrefBrackets, "$1").replace(this.rules.inline.anyPunctuation, "$1") : "", r = n2[3] ? n2[3].substring(1, n2[3].length - 1).replace(this.rules.inline.anyPunctuation, "$1") : n2[3];
      return { type: "def", tag: t, raw: Q(n2[0], `
`), href: s, title: r };
    }
  }
  table(e) {
    let { block: n2, other: t } = this.rules, s;
    if (this.options.gfm && !this.options.pedantic) {
      let h = e.includes(`
`) && t.tableHeader.exec(e);
      if (!h)
        return;
      if (s = Fe(h, this.rules), !s || je(e, this.lexer?.state)) {
        this.lexer && (this.lexer.state.rejectedTable = h[0]);
        return;
      }
    }
    let r = n2.table.exec(e);
    if (!r || (s ??= Fe(r, this.rules), !s))
      return;
    let [i, o] = s, u = r[3] && t.tableContent.test(r[3]) ? r[3].replace(t.tableRowBlankLine, "").split(`
`) : [], c = o.map((h) => t.tableAlignRight.test(h) ? "right" : t.tableAlignCenter.test(h) ? "center" : t.tableAlignLeft.test(h) ? "left" : null), l = (h, p) => h.map((f, d) => ({ text: f, tokens: this.lexer.inline(f), header: p, align: c[d] }));
    return { type: "table", raw: Q(r[0], `
`), header: l(i, true), align: c, rows: u.map((h) => l($e(h, i.length), false)) };
  }
  lheading(e) {
    let { block: n2, other: t } = this.rules, r = (!this.options.pedantic && this.lexer?.state.lastToken?.type === "def" ? n2.lheadingAfterDef : n2.lheading).exec(e);
    if (r) {
      if (this.options.gfm && !this.options.pedantic && t.tableDelimiter.test(r[1]))
        for (let o = 0, u;(u = r[1].indexOf(`
`, o)) >= 0; o = u + 1) {
          let c = t.tableHeader.exec(r[1].slice(o));
          if (c && !je(e.slice(o), this.lexer?.state)) {
            if (Fe(c, this.rules)) {
              this.lexer && (this.lexer.state.lheadingTableStop = e.length - o);
              return;
            }
            break;
          }
        }
      let i = r[1].trim();
      return !this.options.pedantic && i.includes(`
`) && (i = i.replace(t.setextContinuationIndent, `
`)), { type: "heading", raw: Q(r[0], `
`), depth: r[2].charAt(0) === "=" ? 1 : 2, text: i, tokens: this.lexer.inline(i) };
    }
  }
  paragraph(e) {
    let { block: n2, other: t } = this.rules, s = this.lexer.state.rejectedTable, i = (s && e.startsWith(s) ? Lt(n2.paragraph) : n2.paragraph).exec(e);
    if (i) {
      let o = i[1].endsWith(`
`) ? i[1].slice(0, -1) : i[1], u = o.indexOf(`
`) === -1 && o.charCodeAt(0) > 32 ? o : o.replace(t.leadingSpaceTabGlobal, "");
      return { type: "paragraph", raw: i[0], text: u, tokens: this.lexer.inline(u) };
    }
  }
  text(e) {
    let { block: n2, other: t } = this.rules, s = n2.text.exec(e);
    if (s) {
      let r = this.lexer?.state, i = this.options.gfm && !this.options.pedantic, o = t.textIndentedContinuation.exec(e.slice(s[0].length))?.[0] ?? "", u = s[0] + o;
      if (o && i) {
        let l = u.lastIndexOf(`
`), h = e.slice(l + 1);
        Fe(t.tableHeader.exec(h), this.rules) && !je(h, r) && (u = u.slice(0, l));
      }
      let c = u;
      return i && (o || je(e, r) || r?.inBlockquote && r.lastToken?.type === "text") ? c = u.replace(t.leadingSpaceTabGlobal, "") : o && (c = s[0] + o.replace(t.codeRemoveIndent, "")), { type: "text", raw: u, text: c, tokens: this.lexer.inline(c) };
    }
  }
  escape(e) {
    if (e.charCodeAt(0) !== 92)
      return;
    let n2 = this.rules.inline.escape.exec(e);
    if (n2)
      return { type: "escape", raw: n2[0], text: n2[1] };
  }
  tag(e) {
    if (e.charCodeAt(0) !== 60)
      return;
    if (this.rules.inline.tag === Ne) {
      let t = ut(this, e);
      if (t && !we(t, t.src.length - e.length))
        return;
    }
    let n2 = this.rules.inline.tag.exec(e);
    if (n2)
      return !this.lexer.state.inLink && this.rules.other.startATag.test(n2[0]) ? this.lexer.state.inLink = true : this.lexer.state.inLink && this.rules.other.endATag.test(n2[0]) && (this.lexer.state.inLink = false), !this.lexer.state.inRawBlock && this.rules.other.startPreScriptTag.test(n2[0]) ? this.lexer.state.inRawBlock = true : this.lexer.state.inRawBlock && this.rules.other.endPreScriptTag.test(n2[0]) && (this.lexer.state.inRawBlock = false), { type: "html", raw: n2[0], inLink: this.lexer.state.inLink, inRawBlock: this.lexer.state.inRawBlock, block: false, text: n2[0] };
  }
  link(e) {
    if (this.lexer.state.linkParenPossible === false)
      return;
    let n2 = e.charCodeAt(0);
    if (n2 !== 91 && n2 !== 33)
      return;
    let t = this.rules.inline.link.exec(e);
    if (t) {
      let s = t[0].charAt(0) === "!" ? 2 : 1;
      if (!this.options.pedantic && rn(e, t[1], s, this.rules, this))
        return;
      let r = t[2].trim();
      if (!this.options.pedantic && this.rules.other.startAngleBracket.test(r)) {
        if (!this.rules.other.endAngleBracket.test(r))
          return;
        let c = Q(r.slice(0, -1), "\\");
        if ((r.length - c.length) % 2 === 0)
          return;
      } else {
        let c = at(t[2], "()");
        if (c === -2)
          return;
        if (c > -1) {
          let h = (t[0].charAt(0) === "!" ? 5 : 4) + t[1].length + c;
          t[2] = t[2].substring(0, c), t[0] = t[0].substring(0, h).trim(), t[3] = "";
        }
      }
      let i = Q(t[0].slice(0, -1), "\\");
      if ((t[0].length - i.length) % 2 === 0)
        return;
      let o = t[2], u = "";
      if (this.options.pedantic) {
        let c = this.rules.other.pedanticHrefTitle.exec(o);
        c && (o = c[1], u = c[3]);
      } else
        u = t[3] ? t[3].slice(1, -1) : "";
      return this.options.pedantic && (o = o.trim()), this.rules.other.startAngleBracket.test(o) && (this.options.pedantic && !this.rules.other.endAngleBracket.test(r) ? o = o.slice(1) : o = o.slice(1, -1)), Yt(t, { href: o && o.replace(this.rules.inline.anyPunctuation, "$1"), title: u && u.replace(this.rules.inline.anyPunctuation, "$1") }, t[0], this.lexer, this.rules);
    }
  }
  reflink(e, n2) {
    let t = e.charCodeAt(0);
    if (t !== 91 && t !== 33)
      return;
    let s;
    if ((s = this.rules.inline.reflink.exec(e)) || (s = this.rules.inline.nolink.exec(e))) {
      let r = s[0].charAt(0) === "!" ? 2 : 1;
      if (!this.options.pedantic && rn(e, s[1], r, this.rules, this))
        return;
      let i = n2[xe(s[2] || s[1], this.options.pedantic)];
      if (!i) {
        let o = s[0].charAt(0);
        return { type: "text", raw: o, text: o };
      }
      return Yt(s, i, s[0], this.lexer, this.rules);
    }
  }
  emStrong(e, n2, t = "") {
    let s = e[0];
    if (s !== "*" && s !== "_")
      return;
    let r = n2.length - e.length, i = Me(this, n2, s);
    if (i <= r)
      return;
    let o = this.rules.inline.emStrongLDelim.exec(e);
    if (!o || !o[1] && !o[2] && !o[3] && !o[4])
      return;
    let u = t === s, c = r;
    for (;!this.options.pedantic && c > 0 && n2[c - 1] === s; )
      c--;
    let l = [...n2.slice(Math.max(0, c - 2), c)].at(-1) ?? "", h = l === "*" || l === "_" || this.rules.inline.punctuation.test(l);
    c < r && (t = l);
    let p = c < r ? h : t === "*" || t === "_" || this.rules.inline.punctuation.test(t);
    if (o[4] && this.rules.other.unicodeAlphaNumeric.test(t))
      return;
    let f = o[1] || o[3] || "";
    if (!f || !t || p) {
      let d = [...o[0]].length - 1, P, x, L = d, $ = 0, k = 0, E = 0, m = 0, z = s === "*" ? "_" : "*", b = r - c + d, R = !this.options.pedantic && !!l.trim() && (!!f || s === "*" && !h), S = s === "*" ? this.rules.inline.emStrongRDelimAst : this.rules.inline.emStrongRDelimUnd, M = r + d;
      if (i < M)
        return;
      n2 = n2.slice(-1 * e.length + d);
      let C = i - M;
      for (S.lastIndex = 0;(o = S.exec(n2)) !== null && !(o.index > C); ) {
        if (P = o[1] || o[2] || o[3] || o[4] || o[5] || o[6], !P)
          continue;
        x = [...P].length;
        let G = x > L - d, I = x <= k && !!((E + x) % 3 || !(E % 3 || x % 3));
        if (I) {
          for (;m < o.index && n2[m] !== z; )
            m++;
          I = m >= o.index;
        }
        if (o[3] || o[4]) {
          L += x;
          continue;
        } else if ((o[5] || o[6] || R && G) && b % 3 && !((b + x) % 3)) {
          if (u && (o[5] || o[6]))
            break;
          I ? ($ -= x, k -= x) : ($ += x, !this.options.pedantic && (o[5] || o[6]) && (k += x, E = x));
          continue;
        }
        if (I && L <= x) {
          if (x !== k || S.lastIndex > C)
            break;
          k = 0, $ -= x, C = n2.indexOf(s, S.lastIndex);
          continue;
        }
        if (L -= x, G && (k = 0), L > 0)
          continue;
        x = Math.min(x, x + L + $);
        let y = [...o[0]][0].length, T = e.slice(0, d + o.index + y + x);
        if (Math.min(d, x) % 2) {
          let A = T.slice(1, -1);
          return { type: "em", raw: T, text: A, tokens: this.lexer.inlineTokens(A) };
        }
        let F = T.slice(2, -2);
        return { type: "strong", raw: T, text: F, tokens: this.lexer.inlineTokens(F) };
      }
    }
  }
  codespan(e) {
    if (e.charCodeAt(0) !== 96)
      return;
    let n2 = this.rules.inline.code.exec(e);
    if (n2) {
      let t = n2[2].replace(this.rules.other.newLineCharGlobal, " "), s = this.rules.other.nonSpaceChar.test(t), r = this.rules.other.startingSpaceChar.test(t) && this.rules.other.endingSpaceChar.test(t);
      return s && r && (t = t.substring(1, t.length - 1)), { type: "codespan", raw: n2[0], text: t };
    }
  }
  br(e) {
    let n2 = e.charCodeAt(0);
    if (n2 !== 32 && n2 !== 92 && n2 !== 10)
      return;
    let t = this.rules.inline.br.exec(e);
    if (t)
      return { type: "br", raw: t[0] };
  }
  del(e, n2, t = "") {
    if (e.charCodeAt(0) !== 126)
      return;
    let s = n2.length - e.length, r = Be(this, n2);
    if (r <= s)
      return;
    let i = this.rules.inline.delLDelim.exec(e);
    if (!i)
      return;
    if (!(i[1] || "") || !t || t === "*" || t === "_" || s > 0 && n2[s - 1] === "_" || this.rules.inline.punctuation.test(t)) {
      let u = [...i[0]].length - 1, c, l, h = u, p = this.rules.inline.delRDelim, f = s + u;
      if (r < f)
        return;
      n2 = n2.slice(-1 * e.length + u);
      let d = r - f;
      for (p.lastIndex = 0;(i = p.exec(n2)) !== null && !(i.index > d); ) {
        if (c = i[1] || i[2] || i[3] || i[4] || i[5] || i[6], !c || (l = [...c].length, l !== u))
          continue;
        if (i[3] || i[4]) {
          h += l;
          continue;
        }
        if (h -= l, h > 0)
          continue;
        l = Math.min(l, l + h);
        let P = [...i[0]][0].length, x = e.slice(0, u + i.index + P + l), L = x.slice(u, -u);
        return { type: "del", raw: x, text: L, tokens: this.lexer.inlineTokens(L) };
      }
    }
  }
  autolink(e) {
    if (e.charCodeAt(0) !== 60)
      return;
    let n2 = this.rules.inline.autolink.exec(e);
    if (n2) {
      let t, s;
      return n2[2] === "@" ? (t = n2[1], s = "mailto:" + t) : (t = n2[1], s = t), { type: "link", raw: n2[0], text: t, href: s, autolink: true, tokens: [{ type: "text", raw: t, text: t }] };
    }
  }
  url(e) {
    let n2;
    if (n2 = this.rules.inline.url.exec(e)) {
      let t, s;
      return n2[2] === "@" ? (t = n2[0], s = "mailto:" + t) : (t = n2[0].slice(0, Ut(n2[0])), n2[1] === "www." ? s = "http://" + t : s = t), { type: "link", raw: t, text: t, href: s, autolink: true, tokens: [{ type: "text", raw: t, text: t }] };
    }
  }
  inlineText(e) {
    return dt(e, this.rules.inline.text, this.lexer.state.inRawBlock);
  }
};
function dt(a2, e, n2) {
  let t = e.exec(a2);
  if (t)
    return { type: "text", raw: t[0], text: n2 ? t[0] : Wt(t[0]), escaped: n2 };
}
var q = class a2 {
  tokens;
  options;
  state;
  inlineQueue;
  tokenizer;
  #e;
  #t;
  #n = false;
  constructor(e) {
    this.tokens = [], this.tokens.links = Object.create(null), this.options = e || j, this.options.tokenizer = this.options.tokenizer || new w, this.tokenizer = this.options.tokenizer, this.tokenizer.options = this.options, this.tokenizer.lexer = this, this.inlineQueue = [], this.state = { inLink: false, inRawBlock: false, linkEmitted: false, linkParenPossible: true, top: true, inBlockquote: false };
    let n2 = { other: O, block: Te.normal, inline: J.normal };
    this.options.pedantic ? (n2.block = Te.pedantic, n2.inline = J.pedantic) : this.options.gfm && (n2.block = Te.gfm, this.options.breaks ? n2.inline = J.breaks : n2.inline = J.gfm), this.tokenizer.rules = n2;
  }
  #r(e, n2) {
    let t = e === this.#t ? this.#n : e.raw.endsWith(`
`);
    e.raw += (t ? "" : `
`) + n2, this.#t = e, this.#n = n2.length > 0 ? n2.endsWith(`
`) : true;
  }
  static get rules() {
    return { block: Te, inline: J };
  }
  static lex(e, n2) {
    return new a2(n2).lex(e);
  }
  static lexInline(e, n2) {
    let t = new a2(n2);
    return e.includes("\r") && (e = e.replace(O.carriageReturn, `
`)), t.inlineTokens(e);
  }
  lex(e) {
    e = e.replace(O.carriageReturn, `
`), this.blockTokens(e, this.tokens);
    for (let n2 = 0;n2 < this.inlineQueue.length; n2++) {
      let t = this.inlineQueue[n2];
      this.state.inRawBlock = false, this.inlineTokens(t.src, t.tokens);
    }
    return this.inlineQueue = [], this.tokens;
  }
  blockTokens(e, n2 = [], t = false) {
    this.tokenizer.lexer = this;
    let s = this.state.lastToken;
    this.options.pedantic && (e = e.replace(O.tabCharGlobal, "    ").replace(O.spaceLine, ""));
    let r = false, i = 0, o = 1 / 0, u, c = this.options.gfm && !this.options.pedantic && this.tokenizer.paragraph === w.prototype.paragraph;
    for (;e; ) {
      if (e.length < o)
        o = e.length;
      else {
        this.#s(e.charCodeAt(0));
        break;
      }
      this.state.lastToken = n2.at(-1);
      let l;
      if (this.options.extensions?.block?.some((p) => (l = p.call({ lexer: this }, e, n2)) ? (e = e.substring(l.raw.length), n2.push(l), r = false, true) : false))
        continue;
      if (l = this.tokenizer.space(e)) {
        e = e.substring(l.raw.length);
        let p = n2.at(-1);
        l.raw.length === 1 && p !== undefined ? (p.raw += l.raw, p === this.#t && (this.#n = l.raw === `
`)) : (n2.push(l), r = false);
        continue;
      }
      if (l = this.tokenizer.code(e)) {
        e = e.substring(l.raw.length);
        let p = n2.at(-1);
        p?.type === "paragraph" || p?.type === "text" ? (this.#r(p, l.raw), p.text += `
` + l.text, this.inlineQueue.at(-1).src = p.text, r && l.raw.includes(`
`) && O.lheadingContInterrupt.test(l.raw) && (r = false)) : (n2.push(l), r = false);
        continue;
      }
      if (l = this.tokenizer.fences(e)) {
        e = e.substring(l.raw.length), n2.push(l), r = false;
        continue;
      }
      if (l = this.tokenizer.heading(e)) {
        e = e.substring(l.raw.length), n2.push(l), r = false;
        continue;
      }
      if (l = this.tokenizer.hr(e)) {
        e = e.substring(l.raw.length), n2.push(l), r = false;
        continue;
      }
      if (l = this.tokenizer.blockquote(e)) {
        e = e.substring(l.raw.length), n2.push(l), r = false;
        continue;
      }
      if (l = this.tokenizer.list(e)) {
        e = e.substring(l.raw.length), n2.push(l), r = false;
        continue;
      }
      if (l = this.tokenizer.html(e)) {
        e = e.substring(l.raw.length), n2.push(l), r = false;
        continue;
      }
      if (l = this.tokenizer.def(e)) {
        e = e.substring(l.raw.length);
        let p = n2.at(-1);
        p?.type === "paragraph" || p?.type === "text" ? (this.#r(p, l.raw), p.text += `
` + l.raw, this.inlineQueue.at(-1).src = p.text, r && l.raw.includes(`
`) && O.lheadingContInterrupt.test(l.raw) && (r = false)) : (this.tokens.links[l.tag] || (this.tokens.links[l.tag] = { href: l.href, title: l.title }), n2.push(l), r = false);
        continue;
      }
      if (l = this.tokenizer.table(e)) {
        e = e.substring(l.raw.length), n2.push(l), r = false;
        continue;
      }
      if (r && e.length < i && (r = false, i = 0), !r) {
        if (l = this.tokenizer.lheading(e)) {
          e = e.substring(l.raw.length), n2.push(l), i = 0;
          continue;
        }
        this.state.lheadingTableStop ? (i = this.state.lheadingTableStop, this.state.lheadingTableStop = undefined) : i = 0;
      }
      let h = e;
      if (this.options.extensions?.startBlock) {
        let p = 1 / 0, f = e.slice(1), d;
        this.options.extensions.startBlock.forEach((P) => {
          d = P.call({ lexer: this }, f), typeof d == "number" && d >= 0 && (p = Math.min(p, d));
        }), p < 1 / 0 && p >= 0 && (h = e.substring(0, p + 1));
      }
      if (this.state.top && (l = this.tokenizer.paragraph(h))) {
        let p = n2.at(-1);
        (t || p === u && c) && p?.type === "paragraph" ? (this.#r(p, l.raw), p.text += `
` + l.text, this.inlineQueue.pop(), this.inlineQueue.at(-1).src = p.text, u = p) : (n2.push(l), u = l), t = h.length !== e.length, e = e.substring(l.raw.length), r = false;
        continue;
      }
      if (l = this.tokenizer.text(e)) {
        e = e.substring(l.raw.length), e.indexOf(`
`, 1) !== -1 && (this.#e ??= !this.options.pedantic && this.tokenizer.lheading === w.prototype.lheading && this.tokenizer.space === w.prototype.space && this.tokenizer.code === w.prototype.code && this.tokenizer.hr === w.prototype.hr && this.tokenizer.list === w.prototype.list && this.tokenizer.html === w.prototype.html && this.tokenizer.def === w.prototype.def && this.tokenizer.table === w.prototype.table && this.tokenizer.text === w.prototype.text, this.#e && (r ? O.lheadingLineInterrupt.test(l.raw) && (r = false) : !O.lheadingStartBlocker.test(l.raw) && !O.lheadingLineInterrupt.test(l.raw) && (r = true)));
        let p = n2.at(-1);
        p?.type === "text" ? (this.#r(p, l.raw), p.text += `
` + l.text, this.inlineQueue.pop(), this.inlineQueue.at(-1).src = p.text) : n2.push(l);
        continue;
      }
      if (e) {
        this.#s(e.charCodeAt(0));
        break;
      }
    }
    return this.state.top = true, this.state.rejectedTable = undefined, this.state.lastToken = s, n2;
  }
  inline(e, n2 = []) {
    return this.inlineQueue.push({ src: e, tokens: n2 }), n2;
  }
  #o(e) {
    if (!e.includes("["))
      return false;
    let n2 = this.tokenizer.rules.inline.link;
    for (let t of e.matchAll(this.tokenizer.rules.inline.blockSkip))
      if (n2.test(t[0]) && e.charAt(t.index - 1) !== "!")
        return true;
    for (let t of e.matchAll(this.tokenizer.rules.inline.reflinkSearch)) {
      let s = t[0], r = s.lastIndexOf("[");
      if (!(s.charAt(0) === "!" || !Object.hasOwn(this.tokens.links, xe(s.slice(r + 1, -1), this.options.pedantic))) && !(r > 1 && this.#o(s.slice(1, r - 1))))
        return true;
    }
    return false;
  }
  inlineTokens(e, n2 = []) {
    this.tokenizer.lexer = this;
    let t = this.state.linkParenPossible;
    this.state.linkParenPossible = e.includes(")");
    try {
      return this.#l(e, n2);
    } finally {
      this.state.linkParenPossible = t;
    }
  }
  #l(e, n2) {
    let t = e.includes("*") || e.includes("_") || e.includes("~"), s = e.indexOf("<"), r = s !== -1 && e.indexOf("<", s + 1) !== -1 ? { src: e, currentSrc: e } : undefined, i = this.tokenizer.emStrong === w.prototype.emStrong && this.tokenizer.del === w.prototype.del, o = t || this.options.hooks?.emStrongMask || !i ? this.#c(e, r) : e;
    if (!t && !r)
      return this.#a(e, o, n2, false);
    let u = t && i && !this.options.extensions?.inline?.length && this.tokenizer.escape === w.prototype.escape && this.tokenizer.tag === w.prototype.tag && this.tokenizer.link === w.prototype.link && this.tokenizer.reflink === w.prototype.reflink && this.tokenizer.codespan === w.prototype.codespan && this.tokenizer.br === w.prototype.br && this.tokenizer.autolink === w.prototype.autolink && this.tokenizer.url === w.prototype.url && this.tokenizer.inlineText === w.prototype.inlineText, c = this.tokenizer;
    Qt(c, t ? o : undefined, r);
    try {
      return this.#a(e, o, n2, u, r);
    } finally {
      Kt(c);
    }
  }
  #i(e, n2) {
    let t = e.at(-1);
    t?.type === "text" && !!t.escaped === this.state.inRawBlock ? (t.raw += n2, t.text += n2) : e.push({ type: "text", raw: n2, text: n2, escaped: this.state.inRawBlock });
  }
  #a(e, n2, t, s, r) {
    let i = this.tokenizer.url === w.prototype.url && this.tokenizer.inlineText === w.prototype.inlineText && vt(this.tokenizer.rules.inline), o = e.length, u = i && e.includes("@") ? e.matchAll(i.bare) : undefined, c = u?.next().value, l = false, h = "", p = 1 / 0, f = -1;
    for (;e; ) {
      if (r && (r.currentSrc = e), e.length < p)
        p = e.length;
      else {
        this.#s(e.charCodeAt(0));
        break;
      }
      l || (h = ""), l = false;
      let d;
      if (this.options.extensions?.inline?.some((k) => (d = k.call({ lexer: this }, e, t)) ? (e = e.substring(d.raw.length), t.push(d), true) : false))
        continue;
      if (d = this.tokenizer.escape(e)) {
        e = e.substring(d.raw.length), t.push(d);
        continue;
      }
      if (d = this.tokenizer.tag(e)) {
        e = e.substring(d.raw.length), t.push(d);
        continue;
      }
      if (d = this.tokenizer.link(e)) {
        e = e.substring(d.raw.length), t.push(d);
        continue;
      }
      if (d = this.tokenizer.reflink(e, this.tokens.links)) {
        e = e.substring(d.raw.length);
        let k = t.at(-1);
        d.type === "text" && k?.type === "text" ? (k.raw += d.raw, k.text += d.text) : t.push(d);
        continue;
      }
      let P = s ? e[0] : "";
      if (P === "*" || P === "_") {
        let k = n2.length - e.length;
        if (Me(this.tokenizer, n2, P) <= k) {
          let m = 1;
          for (;m < e.length && e.charCodeAt(m) === P.charCodeAt(0); )
            m++;
          this.#i(t, e.substring(0, m)), e = e.substring(m), h = P, l = true;
          continue;
        } else if (k >= f) {
          let m = false;
          if (P === "_" && u && !this.state.inLink) {
            for (;c && c.index + c[0].length <= k; )
              c = u.next().value;
            m = !!c && c.index + c[1].length <= k;
          }
          if (!m) {
            let z = 1;
            for (;z < e.length && e.charCodeAt(z) === P.charCodeAt(0); )
              z++;
            if (f = k + z, z > 2) {
              let b = Xt(this.tokenizer, n2, P, k + z), R = z - b;
              if (R > 0) {
                this.#i(t, e.slice(0, R)), e = e.slice(R), P !== "_" && (h = P), l = true;
                continue;
              }
            }
          }
        }
      } else if (P === "~") {
        let k = n2.length - e.length;
        if (Be(this.tokenizer, n2) <= k) {
          let m = 1;
          for (;m < e.length && e.charCodeAt(m) === 126; )
            m++;
          this.#i(t, e.substring(0, m)), e = e.substring(m), h = P, l = true;
          continue;
        }
      }
      if (d = this.tokenizer.emStrong(e, n2, h)) {
        e = e.substring(d.raw.length), t.push(d);
        continue;
      }
      if (d = this.tokenizer.codespan(e)) {
        e = e.substring(d.raw.length), t.push(d);
        continue;
      }
      if (d = this.tokenizer.br(e)) {
        e = e.substring(d.raw.length), t.push(d);
        continue;
      }
      if (d = this.tokenizer.del(e, n2, h)) {
        e = e.substring(d.raw.length), t.push(d);
        continue;
      }
      if (d = this.tokenizer.autolink(e)) {
        e = e.substring(d.raw.length), t.push(d);
        continue;
      }
      let x = 1 / 0, L = 1 / 0;
      if (u && !this.state.inLink) {
        let k = o - e.length;
        for (;c && c.index + c[0].length <= k; )
          c = u.next().value;
        c && (x = c.index + c[1].length - k, L = c.index + c[0].length - k);
      }
      if (!this.state.inLink && (!i || x <= 0 || i.urlStart.test(e)) && (d = this.tokenizer.url(e))) {
        e = e.substring(d.raw.length), t.push(d);
        continue;
      }
      let $ = e;
      if (this.options.extensions?.startInline) {
        let k = 1 / 0, E = e.slice(1), m;
        this.options.extensions.startInline.forEach((z) => {
          m = z.call({ lexer: this }, E), typeof m == "number" && m >= 0 && (k = Math.min(k, m));
        }), k < 1 / 0 && k >= 0 && ($ = e.substring(0, k + 1));
      }
      if (x > 0 && L < $.length && ($ = $.slice(0, x)), d = i ? dt($, i.text, this.state.inRawBlock) : this.tokenizer.inlineText($), d) {
        if (e = e.substring(d.raw.length), d.raw.slice(-1) !== "_") {
          let E = d.raw, m = E.charCodeAt(E.length - 1);
          h = m >= 56320 && m <= 57343 && E.length >= 2 && E.charCodeAt(E.length - 2) >= 55296 && E.charCodeAt(E.length - 2) <= 56319 ? E.slice(-2) : E.slice(-1);
        }
        l = true;
        let k = t.at(-1);
        k?.type === "text" ? (k.raw += d.raw, k.text += d.text) : t.push(d);
        continue;
      }
      if (e) {
        this.#s(e.charCodeAt(0));
        break;
      }
    }
    return t;
  }
  #u(e, n2, t) {
    let { blockSkip: s, tag: r, autolink: i } = this.tokenizer.rules.inline, o = r === Ne, u = i === ht, c = t && e !== n2, l = "", h = 0, p;
    for (s.lastIndex = 0;p = s.exec(e); ) {
      let f = p.index + (p[2] ? p[2].length : 0), d = p.index + p[0].length;
      if (e.charAt(f) === "<") {
        let P = !o || !t || we(t, f), x = !u || !t || p[0] !== "<" || c && (t.lastGt ??= n2.lastIndexOf(">")) > f;
        if (!P && !x) {
          s.lastIndex = f + 1;
          continue;
        }
        let L = n2.slice(f), $ = P && r.exec(L) || x && i.exec(L);
        if (!$) {
          s.lastIndex = f + 1;
          continue;
        }
        d = f + $[0].length, s.lastIndex = d;
      }
      l += e.slice(h, f) + "[" + "a".repeat(d - f - 2) + "]", h = d;
    }
    return l + e.slice(h);
  }
  #c(e, n2) {
    let t = e;
    if (this.tokens.links && e.includes("[")) {
      let s = this.tokenizer.rules.inline.reflinkSearch, r = (i) => {
        let o = i.lastIndexOf("[");
        if (!Object.hasOwn(this.tokens.links, xe(i.slice(o + 1, -1), this.options.pedantic)))
          return i;
        if (o > 1 && i.charAt(0) !== "!") {
          let u = i.slice(1, o - 1);
          if (this.#o(u))
            return "[" + u.replace(s, r) + "][" + "a".repeat(i.length - o - 2) + "]";
        }
        return "[" + "a".repeat(i.length - 2) + "]";
      };
      t = t.replace(s, r);
    }
    return t = t.replace(this.tokenizer.rules.inline.anyPunctuationOutsideCode, (s, r, i) => i ? "+".repeat(s.length) : r ? r + s.slice(r.length, -r.length).replaceAll("`", "+") + r : s), t = this.#u(t, e, n2), t = this.options.hooks?.emStrongMask?.call({ lexer: this }, t) ?? t, t;
  }
  #s(e) {
    let n2 = "Infinite loop on byte: " + e;
    if (this.options.silent)
      console.error(n2);
    else
      throw new Error(n2);
  }
};
function ft(a3, e = false) {
  let n2;
  for (let t = 0;t < a3.length; t++) {
    let s = a3[t], r = s;
    if (s.type === "codespan" || s.type === "escape" || e && s.type === "text") {
      let i = D(s.text, true);
      i !== s.text && (r = { ...s, text: i });
    } else if (s.type === "link" && s.autolink) {
      let i = D(s.text, true), o = s.tokens, u = o && (o.length === 1 && o[0].type === "text" && o[0].text === s.text ? i !== s.text ? [{ ...o[0], text: i }] : o : ft(o, true));
      (i !== s.text || u !== o) && (r = u !== o ? { ...s, text: i, tokens: u } : { ...s, text: i });
    } else if ("tokens" in s && s.tokens) {
      let i = ft(s.tokens, e);
      i !== s.tokens && (r = { ...s, tokens: i });
    }
    r !== s ? (n2 || (n2 = a3.slice(0, t)), n2.push(r)) : n2 && n2.push(s);
  }
  return n2 || a3;
}
var K = class {
  options;
  parser;
  constructor(e) {
    this.options = e || j;
  }
  space(e) {
    return "";
  }
  code({ text: e, lang: n2, escaped: t }) {
    let s = (n2 || "").trim().match(O.notSpaceStart)?.[0], r = e ? e.replace(O.endingNewline, "") + `
` : "";
    return s ? '<pre><code class="language-' + D(s) + '">' + (t ? r : D(r, true)) + `</code></pre>
` : "<pre><code>" + (t ? r : D(r, true)) + `</code></pre>
`;
  }
  blockquote({ tokens: e }) {
    return `<blockquote>
${this.parser.parse(e)}</blockquote>
`;
  }
  html({ text: e }) {
    return e;
  }
  def(e) {
    return "";
  }
  heading({ tokens: e, depth: n2 }) {
    return `<h${n2}>${this.parser.parseInline(e)}</h${n2}>
`;
  }
  hr(e) {
    return `<hr>
`;
  }
  list(e) {
    let { ordered: n2, start: t } = e, s = "";
    for (let o = 0;o < e.items.length; o++) {
      let u = e.items[o];
      s += this.listitem(u);
    }
    let r = n2 ? "ol" : "ul", i = n2 && t !== 1 ? ' start="' + t + '"' : "";
    return "<" + r + i + `>
` + s + "</" + r + `>
`;
  }
  listitem(e) {
    return `<li>${this.parser.parse(e.tokens)}</li>
`;
  }
  checkbox({ checked: e }) {
    return "<input " + (e ? 'checked="" ' : "") + 'disabled="" type="checkbox"> ';
  }
  paragraph({ tokens: e }) {
    return `<p>${this.parser.parseInline(e)}</p>
`;
  }
  table(e) {
    let n2 = "", t = "";
    for (let r = 0;r < e.header.length; r++)
      t += this.tablecell(e.header[r]);
    n2 += this.tablerow({ text: t });
    let s = "";
    for (let r = 0;r < e.rows.length; r++) {
      let i = e.rows[r];
      t = "";
      for (let o = 0;o < i.length; o++)
        t += this.tablecell(i[o]);
      s += this.tablerow({ text: t });
    }
    return s && (s = `<tbody>${s}</tbody>`), `<table>
<thead>
` + n2 + `</thead>
` + s + `</table>
`;
  }
  tablerow({ text: e }) {
    return `<tr>
${e}</tr>
`;
  }
  tablecell(e) {
    let n2 = this.parser.parseInline(e.tokens), t = e.header ? "th" : "td";
    return (e.align ? `<${t} align="${e.align}">` : `<${t}>`) + n2 + `</${t}>
`;
  }
  strong({ tokens: e }) {
    return `<strong>${this.parser.parseInline(e)}</strong>`;
  }
  em({ tokens: e }) {
    return `<em>${this.parser.parseInline(e)}</em>`;
  }
  codespan({ text: e }) {
    return `<code>${D(e, true)}</code>`;
  }
  br(e) {
    return "<br>";
  }
  del({ tokens: e }) {
    return `<del>${this.parser.parseInline(e)}</del>`;
  }
  link({ href: e, title: n2, text: t, tokens: s, autolink: r }) {
    let i = r ? D(t, true) : this.parser.parseInline(s), o = it(e);
    if (o === null)
      return i;
    e = D(o, r);
    let u = '<a href="' + e + '"';
    return n2 && (u += ' title="' + D(n2) + '"'), u += ">" + i + "</a>", u;
  }
  image({ href: e, title: n2, text: t, tokens: s }) {
    s && (t = this.parser.parseInline(ft(s), this.parser.textRenderer));
    let r = it(e);
    if (r === null)
      return D(t);
    e = r;
    let i = `<img src="${D(e)}" alt="${D(t)}"`;
    return n2 && (i += ` title="${D(n2)}"`), i += ">", i;
  }
  text(e) {
    return "tokens" in e && e.tokens ? this.parser.parseInline(e.tokens) : ("escaped" in e) && e.escaped ? e.text : D(e.text);
  }
};
var Y = class {
  parser;
  strong({ text: e, tokens: n2 }) {
    return n2 ? this.parser.parseInline(n2, this) : e;
  }
  em({ text: e, tokens: n2 }) {
    return n2 ? this.parser.parseInline(n2, this) : e;
  }
  codespan({ text: e }) {
    return e;
  }
  del({ text: e, tokens: n2 }) {
    return n2 ? this.parser.parseInline(n2, this) : e;
  }
  html({ text: e }) {
    return e;
  }
  text({ text: e }) {
    return e;
  }
  link({ text: e, tokens: n2 }) {
    return n2 ? this.parser.parseInline(n2, this) : e;
  }
  image({ text: e, tokens: n2 }) {
    return n2 ? this.parser.parseInline(n2, this) : e;
  }
  br() {
    return `
`;
  }
  checkbox({ raw: e }) {
    return e;
  }
};
var H = class a3 {
  options;
  renderer;
  textRenderer;
  constructor(e) {
    this.options = e || j, this.options.renderer = this.options.renderer || new K, this.renderer = this.options.renderer, this.renderer.options = this.options, this.renderer.parser = this, this.textRenderer = new Y, this.textRenderer.parser = this;
  }
  static parse(e, n2) {
    return new a3(n2).parse(e);
  }
  static parseInline(e, n2) {
    return new a3(n2).parseInline(e);
  }
  parse(e) {
    this.renderer.parser = this;
    let n2 = "";
    for (let t = 0;t < e.length; t++) {
      let s = e[t], r = this.options.extensions?.renderers;
      if (r && Object.hasOwn(r, s.type) && r[s.type]) {
        let o = s, u = r[o.type].call({ parser: this }, o);
        if (u !== false || !["space", "hr", "heading", "code", "table", "blockquote", "list", "checkbox", "html", "def", "paragraph", "text"].includes(o.type)) {
          n2 += u === false ? "" : u ?? "";
          continue;
        }
      }
      let i = s;
      switch (i.type) {
        case "space": {
          n2 += this.renderer.space(i);
          break;
        }
        case "hr": {
          n2 += this.renderer.hr(i);
          break;
        }
        case "heading": {
          n2 += this.renderer.heading(i);
          break;
        }
        case "code": {
          n2 += this.renderer.code(i);
          break;
        }
        case "table": {
          n2 += this.renderer.table(i);
          break;
        }
        case "blockquote": {
          n2 += this.renderer.blockquote(i);
          break;
        }
        case "list": {
          n2 += this.renderer.list(i);
          break;
        }
        case "checkbox": {
          n2 += this.renderer.checkbox(i);
          break;
        }
        case "html": {
          n2 += this.renderer.html(i);
          break;
        }
        case "def": {
          n2 += this.renderer.def(i);
          break;
        }
        case "paragraph": {
          n2 += this.renderer.paragraph(i);
          break;
        }
        case "text": {
          n2 += this.renderer.text(i);
          break;
        }
        default: {
          let o = 'Token with "' + i.type + '" type was not found.';
          if (this.options.silent)
            return console.error(o), "";
          throw new Error(o);
        }
      }
    }
    return n2;
  }
  parseInline(e, n2 = this.renderer) {
    n2.parser = this;
    let t = "";
    for (let s = 0;s < e.length; s++) {
      let r = e[s], i = this.options.extensions?.renderers;
      if (i && Object.hasOwn(i, r.type) && i[r.type]) {
        let u = i[r.type].call({ parser: this }, r);
        if (u !== false || !["escape", "html", "link", "image", "checkbox", "strong", "em", "codespan", "br", "del", "text"].includes(r.type)) {
          t += u === false ? "" : u ?? "";
          continue;
        }
      }
      let o = r;
      switch (o.type) {
        case "escape": {
          t += n2.text(o);
          break;
        }
        case "html": {
          t += n2.html(o);
          break;
        }
        case "link": {
          t += n2.link(o);
          break;
        }
        case "image": {
          t += n2.image(o);
          break;
        }
        case "checkbox": {
          t += n2.checkbox(o);
          break;
        }
        case "strong": {
          t += n2.strong(o);
          break;
        }
        case "em": {
          t += n2.em(o);
          break;
        }
        case "codespan": {
          t += n2.codespan(o);
          break;
        }
        case "br": {
          t += n2.br(o);
          break;
        }
        case "del": {
          t += n2.del(o);
          break;
        }
        case "text": {
          t += n2.text(o);
          break;
        }
        default: {
          let u = 'Token with "' + o.type + '" type was not found.';
          if (this.options.silent)
            return console.error(u), "";
          throw new Error(u);
        }
      }
    }
    return t;
  }
};
var Z = class {
  options;
  block;
  constructor(e) {
    this.options = e || j;
  }
  static passThroughHooks = new Set(["preprocess", "postprocess", "processAllTokens", "emStrongMask"]);
  static passThroughHooksRespectAsync = new Set(["preprocess", "postprocess", "processAllTokens"]);
  preprocess(e) {
    return e;
  }
  postprocess(e) {
    return e;
  }
  processAllTokens(e) {
    return e;
  }
  emStrongMask(e) {
    return e;
  }
  provideLexer(e = this.block) {
    return e ? q.lex : q.lexInline;
  }
  provideParser(e = this.block) {
    return e ? H.parse : H.parseInline;
  }
};
var gr = new Set(["options", "parser"]);
var kr = new Set(["options", "rules", "lexer"]);
var mr = new Set(["options", "block"]);
function ne(a4, e) {
  if (Array.isArray(e))
    for (let n2 = 0;n2 < e.length; n2++)
      a4.push(e[n2]);
  else
    a4.push(e);
}
var Pe = class {
  #e = 0;
  defaults = fe();
  options = this.setOptions;
  parse = this.#t(true);
  parseInline = this.#t(false);
  Parser = H;
  Renderer = K;
  TextRenderer = Y;
  Lexer = q;
  Tokenizer = w;
  Hooks = Z;
  constructor(...e) {
    this.use(...e);
  }
  walkTokens(e, n2) {
    return this.walkTokensWithExtensions(e, n2, this.defaults.extensions);
  }
  walkTokensWithExtensions(e, n2, t) {
    let s = [];
    for (let r of e)
      switch (ne(s, n2.call(this, r)), r.type) {
        case "table": {
          let i = r;
          for (let o of i.header)
            ne(s, this.walkTokensWithExtensions(o.tokens, n2, t));
          for (let o of i.rows)
            for (let u of o)
              ne(s, this.walkTokensWithExtensions(u.tokens, n2, t));
          break;
        }
        case "list": {
          let i = r;
          ne(s, this.walkTokensWithExtensions(i.items, n2, t));
          break;
        }
        default: {
          let i = r, o = t?.childTokens && Object.hasOwn(t.childTokens, i.type) ? t.childTokens[i.type] : undefined;
          o ? o.forEach((u) => {
            if (i[u]) {
              let c = i[u].flat(1 / 0);
              ne(s, this.walkTokensWithExtensions(c, n2, t));
            }
          }) : i.tokens && ne(s, this.walkTokensWithExtensions(i.tokens, n2, t));
        }
      }
    return s;
  }
  use(...e) {
    let n2 = this.defaults.extensions || { renderers: Object.create(null), childTokens: Object.create(null) };
    return e.forEach((t) => {
      let s = { ...t };
      if (s.async = this.defaults.async || s.async || false, t.extensions && (t.extensions.forEach((r) => {
        if (!r.name)
          throw new Error("extension name required");
        if ("renderer" in r && r.renderer) {
          let i = r.renderer, o = n2.renderers[r.name];
          o ? n2.renderers[r.name] = function(...u) {
            let c = i.apply(this, u);
            return c === false && (c = o.apply(this, u)), c;
          } : n2.renderers[r.name] = i;
        }
        if ("tokenizer" in r && r.tokenizer) {
          if (!r.level || r.level !== "block" && r.level !== "inline")
            throw new Error("extension level must be 'block' or 'inline'");
          let i = n2[r.level];
          i ? i.unshift(r.tokenizer) : n2[r.level] = [r.tokenizer], r.start && (r.level === "block" ? n2.startBlock ? n2.startBlock.push(r.start) : n2.startBlock = [r.start] : r.level === "inline" && (n2.startInline ? n2.startInline.push(r.start) : n2.startInline = [r.start]));
        }
        "childTokens" in r && r.childTokens && (n2.childTokens[r.name] = r.childTokens);
      }), s.extensions = n2), t.renderer) {
        let r = this.defaults.renderer || new K(this.defaults);
        for (let i in t.renderer) {
          if (!(i in r) || i in Object.prototype)
            throw new Error(`renderer '${i}' does not exist`);
          if (gr.has(i))
            continue;
          let o = i, u = t.renderer[o];
          if (u === undefined)
            continue;
          let c = r[o];
          r[o] = (...l) => {
            let h = u.apply(r, l);
            return h === false && (h = c.apply(r, l)), h === false ? "" : h ?? "";
          };
        }
        s.renderer = r;
      }
      if (t.tokenizer) {
        let r = this.defaults.tokenizer || new w(this.defaults);
        for (let i in t.tokenizer) {
          if (!(i in r) || i in Object.prototype)
            throw new Error(`tokenizer '${i}' does not exist`);
          if (kr.has(i))
            continue;
          let o = i, u = t.tokenizer[o];
          if (u === undefined)
            continue;
          let c = r[o];
          r[o] = (...l) => {
            let h = u.apply(r, l);
            return h === false && (h = c.apply(r, l)), h;
          };
        }
        s.tokenizer = r;
      }
      if (t.hooks) {
        let r = this.defaults.hooks || new Z;
        for (let i in t.hooks) {
          if (!(i in r) || i in Object.prototype)
            throw new Error(`hook '${i}' does not exist`);
          if (mr.has(i))
            continue;
          let o = i, u = t.hooks[o];
          if (u === undefined)
            continue;
          let c = r[o];
          if (Z.passThroughHooks.has(i)) {
            let l = Z.passThroughHooksRespectAsync.has(i);
            r[o] = function(h) {
              let p = (this && typeof this == "object" ? "options" in this && this.options ? this : ("lexer" in this) ? this.lexer?.options?.hooks : undefined : undefined) ?? r;
              if (l && p.options.async)
                return (async () => {
                  let d = await u.call(p, h);
                  return c.call(p, d);
                })();
              let f = u.call(p, h);
              return c.call(p, f);
            };
          } else
            r[o] = function(...l) {
              let h = this && typeof this == "object" && this.options ? this : r;
              if (h.options.async)
                return (async () => {
                  let f = await u.apply(h, l);
                  return f === false && (f = await c.apply(h, l)), f;
                })();
              let p = u.apply(h, l);
              return p === false && (p = c.apply(h, l)), p;
            };
        }
        s.hooks = r;
      }
      if (t.walkTokens) {
        let r = this.defaults.walkTokens, i = t.walkTokens;
        s.walkTokens = function(o) {
          let u = [];
          return ne(u, i.call(this, o)), r && ne(u, r.call(this, o)), u;
        };
      }
      this.defaults = { ...this.defaults, ...s };
    }), this;
  }
  setOptions(e) {
    return this.defaults = { ...this.defaults, ...e }, this;
  }
  lexer(e, n2) {
    return q.lex(e, n2 ?? this.defaults);
  }
  parser(e, n2) {
    return H.parse(e, n2 ?? this.defaults);
  }
  #t(e) {
    return (t, s) => {
      let r = { ...s }, i = { ...this.defaults, ...r }, o = this.#n(!!i.silent, !!i.async);
      if (this.defaults.async === true && r.async === false)
        return o(new Error("marked(): The async option was set to true by an extension. Remove async: false from the parse options object to return a Promise."));
      if (typeof t > "u" || t === null)
        return o(new Error("marked(): input parameter is undefined or null"));
      if (typeof t != "string")
        return o(new Error("marked(): input parameter is of type " + Object.prototype.toString.call(t) + ", string expected"));
      if (i.hooks && ((i.async || this.#e || i.hooks !== this.defaults.hooks) && Object.getPrototypeOf(i.hooks) === Z.prototype && (i.hooks = Object.assign(Object.create(Z.prototype), i.hooks)), i.hooks.options = i, i.hooks.block = e), i.async)
        return (async () => {
          let c = i.hooks ? await i.hooks.preprocess(t) : t, h = await (i.hooks ? await i.hooks.provideLexer(e) : e ? q.lex : q.lexInline)(c, i), p = i.hooks ? await i.hooks.processAllTokens(h) : h;
          i.walkTokens && await Promise.all(this.walkTokensWithExtensions(p, i.walkTokens, i.extensions));
          let d = await (i.hooks ? await i.hooks.provideParser(e) : e ? H.parse : H.parseInline)(p, i);
          return i.hooks ? await i.hooks.postprocess(d) : d;
        })().catch(o);
      let u = i.hooks;
      try {
        u && (this.#e++, t = u.preprocess(t));
        let l = (i.hooks ? i.hooks.provideLexer(e) : e ? q.lex : q.lexInline)(t, i);
        i.hooks && (l = i.hooks.processAllTokens(l)), i.walkTokens && this.walkTokensWithExtensions(l, i.walkTokens, i.extensions);
        let p = (i.hooks ? i.hooks.provideParser(e) : e ? H.parse : H.parseInline)(l, i);
        return i.hooks && (p = i.hooks.postprocess(p)), p;
      } catch (c) {
        return o(c);
      } finally {
        u && this.#e--;
      }
    };
  }
  #n(e, n2) {
    return (t) => {
      let s = t instanceof Error ? t : new Error(String(t)), r = s.message + `
Please report this to https://github.com/markedjs/marked.`;
      if (e) {
        let i = "<p>An error occurred:</p><pre>" + D(r, true) + "</pre>";
        return n2 ? Promise.resolve(i) : i;
      }
      try {
        s.message = r;
      } catch {}
      if (n2)
        return Promise.reject(s);
      throw s;
    };
  }
};
var ce = new Pe;
function _(a4, e) {
  return ce.parse(a4, e);
}
function xr(a4, e) {
  return ce.parseInline(a4, e);
}
_.options = _.setOptions = function(a4) {
  return ce.setOptions(a4), _.defaults = ce.defaults, Ue(_.defaults), _;
};
_.getDefaults = fe;
_.defaults = j;
function br(...a4) {
  return ce.use(...a4), _.defaults = ce.defaults, Ue(_.defaults), _;
}
_.use = br;
_.walkTokens = function(a4, e) {
  return ce.walkTokens(a4, e);
};
_.parseInline = xr;
_.Parser = H;
_.parser = H.parse;
_.Renderer = K;
_.TextRenderer = Y;
_.Lexer = q;
_.lexer = q.lex;
_.Tokenizer = w;
_.Hooks = Z;
_.parse = _;
var cs = _.options;
var ps = _.setOptions;
var hs = _.walkTokens;
var ds = _.parseInline;
var gs = H.parse;
var ks = q.lex;

// src/page.ts
var STYLE2 = `${COLOURS}
body{margin:0 auto;padding:32px 20px 60px;max-width:760px;background:var(--sea);color:var(--ink);font:16px/1.55 system-ui,-apple-system,"Segoe UI",sans-serif;overflow-wrap:anywhere}
a{color:var(--deep)}header svg{max-width:100%;height:auto}h1{margin:0 0 4px}.of{color:var(--mut);margin:0 0 20px}
section>h2{margin:40px 0 0}article{margin:16px 0;padding:14px 18px;background:var(--paper);border:1px solid var(--line);border-radius:8px}
article.talk{border-color:var(--deep)}article:target{outline:3px solid var(--deep)}article>:is(h2,h3):first-child{margin:0 0 8px;font-size:1.2em}
article img{max-width:100%;height:auto}pre{overflow:auto;padding:10px;background:var(--soft);border-radius:4px;font-size:13px;white-space:pre-wrap}code{font-size:.9em}
table{border-collapse:collapse;display:block;overflow:auto}td,th{border:1px solid var(--line);padding:4px 8px;text-align:left}blockquote{margin:0;padding-left:14px;border-left:3px solid var(--line);color:var(--mut)}
.to{margin:12px 0 0;padding:0;list-style:none;color:var(--mut);font-size:14px}
@media print{:root{--sea:#fff!important;--paper:#fff!important;--ink:#000!important;--deep:#00563e!important;--mut:#444!important;--line:#bbb!important;--soft:#f3f3f3!important}body{padding:0;max-width:none;font-size:11pt}header svg{max-height:45vh}h2,h3{break-after:avoid}img,tr{break-inside:avoid}}`;
var marked = new Pe({
  gfm: true,
  renderer: {
    html: ({ text }) => safe(text),
    link({ href, tokens }) {
      const says = this.parser.parseInline(tokens);
      return isWeb(href) || /^mailto:/i.test(href) ? `<a href="${safe(href)}" rel="noreferrer">${says}</a>` : says;
    },
    image: ({ text, href }) => `[${safe(text || href)}]`,
    heading({ tokens, depth }) {
      const level = Math.min(6, depth + 2);
      return `<h${level}>${this.parser.parseInline(tokens)}</h${level}>
`;
    },
    checkbox: ({ checked }) => checked ? "\u2611 " : "\u2610 "
  }
});
var shown = (text) => marked.parse(text.toWellFormed(), { async: false });
function pageOf(board, name) {
  const ids = new Map(board.boxes.map(({ id }, at2) => [id, `box-${at2 + 1}`]));
  const article = (box, level) => {
    const text = bodyOf(box);
    const isText = box.kind === "note" || box.kind === "conversation";
    const to = leadsTo(board, box.id);
    return [
      `<article id="${ids.get(box.id)}"${box.kind === "conversation" ? ` class="talk"` : ""}${box.colour ? ` style="border-top:4px solid ${STRONG[box.colour]}"` : ""}><h${level}>${safe(box.title)}</h${level}>
`,
      ...box.mime?.startsWith("image/") ? [`<img alt="${safe(box.title)}" src="`, { box: box.id }, `">
`] : [],
      box.address ? `<p>${isWeb(box.address) ? `<a href="${safe(box.address)}" rel="noreferrer">${safe(box.address)}</a>` : safe(box.address)}</p>
` : "",
      text ? isText ? shown(text) : box.address ? `<p>${safe(text)}</p>
` : `<pre>${safe(text)}</pre>
` : "",
      to.length ? `<ul class="to">${to.map(({ says, title, box: box2 }) => `<li>${safe(says)}: ${box2 ? `<a href="#${ids.get(box2.id)}">${safe(title)}</a>` : safe(title)}</li>`).join("")}</ul>` : "",
      `</article>
`
    ];
  };
  return [
    `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"><meta name="viewport" content="width=device-width"><meta name="color-scheme" content="light dark"><title>${safe(name)}</title><style>${STYLE2}
</style></head><body>
`,
    `<header><h1>${safe(name)}</h1>${board.project === name ? "" : `<p class="of">${safe(board.project)}</p>`}
${board.boxes.length > 1 ? mapOf(board, ({ id }) => `#${ids.get(id)}`) : ""}</header>
`,
    ...outlineOf(board).flatMap(({ title, boxes }) => ["<section>", title === undefined ? "" : `<h2>${safe(title)}</h2>
`, ...boxes.flatMap((box) => article(box, title === undefined ? 2 : 3)), `</section>
`]),
    `</body></html>
`
  ];
}

// src/picture.ts
var [SIZE2, SMALL, STEP2, PAD2] = [14, 13, 18, 10];
var HEADING = "\x01";
function layOut(box) {
  const width = box.w - 2 * PAD2;
  const wrap = (text, bold, size) => text.trim() ? linesOf(text, width, size, Infinity).map((text2) => ({ text: text2, bold })) : [{ text: "", bold }];
  const title = wrap(box.title.replace(/\s+/g, " "), true, SIZE2);
  const body = [box.address, bodyOf(box).replace(/^\|?[ :|-]*-{3}[ :|-]*\|[ :|-]*\n/gm, "")].filter(Boolean).join(`

`);
  const words = body && readable(body.replace(/^#{1,6}[ \t]+/gm, HEADING));
  const rows = words ? words.split(`
`).flatMap((line) => wrap(line.replaceAll(HEADING, ""), line.startsWith(HEADING), SMALL)) : [];
  return {
    rows: [...title, ...rows.length ? [{ text: "", bold: false }, ...rows] : []],
    picture: box.mime?.startsWith("image/") ? Math.max(Math.round(width * 0.6), box.closed ? 0 : box.h - (title.length + 1) * STEP2) : 0
  };
}
function pictureOf(board) {
  const laid = new Map(board.boxes.map((box) => [box.id, layOut(box)]));
  return drawn(roomy(board, ({ id }) => {
    const { rows, picture } = laid.get(id);
    return rows.length * STEP2 + picture + 2 * PAD2;
  }), 1, (box) => {
    const { id, kind, title, x, y, w: w2, h } = box;
    const { rows, picture } = laid.get(id);
    return [
      `<svg x="${n(x)}" y="${n(y)}" width="${n(w2)}" height="${n(h)}"><title>${safe(title)}</title><rect class="box${kind === "conversation" ? " talk" : ""}" x="1" y="1" width="${n(w2 - 2)}" height="${n(h - 2)}" rx="5"/>${stripOf(box)}
`,
      ...rows.map(({ text, bold }, at2) => text ? textAt(bold ? "title" : "plain", PAD2, PAD2 + SMALL + at2 * STEP2, at2 && !bold ? SMALL : SIZE2, text) + `
` : ""),
      ...picture ? [`<image x="${PAD2}" y="${n(rows.length * STEP2 + PAD2)}" width="${n(w2 - 2 * PAD2)}" height="${n(picture)}" href="`, { box: id }, `"/>`] : [],
      "</svg>"
    ];
  });
}

// src/export.ts
var nameOf = ({ name, part, boxes }) => part && boxes.length === 1 && boxes[0].title.trim() || name;
var one = (end, make) => (board) => {
  const name = nameOf(board);
  return { files: [{ name: `${name}${end}`, text: make(board, name) }] };
};
var FORMATS = {
  markdown: one(".md", markdownOf),
  archive: archiveOf,
  page: one(".html", pageOf),
  pdf: one(".html", pageOf),
  png: one(".svg", pictureOf),
  svg: one(".svg", pictureOf),
  map: one(".svg", (board) => mapOf(board)),
  obsidian: one(".canvas", canvasOf),
  excalidraw: one(".excalidraw", sceneOf)
};
var run = ({ format, board }) => FORMATS[format](board);
var export_default = run;
export {
  export_default as default,
  FORMATS
};
