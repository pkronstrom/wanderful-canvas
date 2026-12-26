// @bun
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
  const { boxes, frames, lines } = roomy(given, (box) => wrapped(words.get(box.id), box.w).length * SIZE * STEP + 2 * PAD);
  const byId = new Map(boxes.map((box) => [box.id, box]));
  const arrows = lines.map((line) => ({ ...line, id: `${line.kind} ${line.from} ${line.to}`, a: byId.get(line.from), b: byId.get(line.to) }));
  const shapes = boxes.flatMap((box) => {
    const { id, x, y, w, h, kind, address } = box;
    const frame = frames.filter((one) => x >= one.x && y >= one.y && x + w <= one.x + one.w && y + h <= one.y + one.h).sort((a, b) => a.w * a.h - b.w * b.h)[0]?.id ?? null;
    const rows = wrapped(words.get(id), w);
    const text = `${id} text`;
    return [
      {
        ...base(id, "rectangle", { x: round(x), y: round(y), width: round(w), height: round(h) }),
        frameId: frame,
        roundness: { type: 3 },
        backgroundColor: "#ffffff",
        ...kind === "conversation" && { strokeColor: "#2f9e44", strokeWidth: 2 },
        link: address && /^https?:\/\//i.test(address) ? address : null,
        boundElements: [{ id: text, type: "text" }, ...arrows.filter(({ a, b }) => a === box || b === box).map((one) => ({ id: one.id, type: "arrow" }))]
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
  const joined = arrows.map(({ id, kind, a, b }) => {
    const beside = a.x + a.w <= b.x || b.x + b.w <= a.x;
    const [sx, sy] = [b.x + b.w / 2 >= a.x + a.w / 2 ? 1 : -1, b.y + b.h / 2 >= a.y + a.h / 2 ? 1 : -1];
    const [from, to] = beside ? [[(1 + sx) / 2, 0.5], [(1 - sx) / 2, 0.5]] : [[0.5, (1 + sy) / 2], [0.5, (1 - sy) / 2]];
    const [x1, y1, x2, y2] = [a.x + a.w * from[0], a.y + a.h * from[1], b.x + b.w * to[0], b.y + b.h * to[1]].map(round);
    const bound = (elementId, fixedPoint) => ({ elementId, fixedPoint, focus: 0, gap: 1, mode: "orbit" });
    return {
      ...base(id, "arrow", { x: x1, y: y1, width: Math.abs(x2 - x1), height: Math.abs(y2 - y1) }),
      strokeColor: "#868e96",
      strokeStyle: kind === "given" ? "dashed" : "solid",
      roundness: { type: 2 },
      points: [[0, 0], [x2 - x1, y2 - y1]],
      startBinding: bound(a.id, from),
      endBinding: bound(b.id, to),
      startArrowhead: null,
      endArrowhead: "arrow",
      elbowed: false
    };
  });
  const areas = frames.map(({ id, title, x, y, w, h }) => ({ ...base(id, "frame", { x: round(x), y: round(y), width: round(w), height: round(h) }), strokeColor: "#bbb", name: title }));
  return `${JSON.stringify({ type: "excalidraw", version: 2, source: "Wanderful", elements: [...joined, ...shapes, ...areas], appState: { viewBackgroundColor: "#ffffff" }, files: {} }, null, 1)}
`;
}

// src/map.ts
var MARGIN = 24;
var STYLE = `
:root{--sea:#edf5f0;--paper:#fff;--ink:#172c25;--deep:#007453;--mut:#475e56;--line:#a9c2b5;--soft:#e0ece5}
@media (prefers-color-scheme:dark){:root{--sea:#101e19;--paper:#1b3028;--ink:#e1f5ea;--deep:#66e3af;--mut:#adc6b9;--line:#4c7060;--soft:#182a23}}
text{font-family:system-ui,-apple-system,"Segoe UI",sans-serif;fill:var(--ink)}
.sea{fill:var(--sea)}.frame{fill:var(--soft);stroke:var(--line)}.frame-title,.words{fill:var(--mut)}.title,.frame-title{font-weight:600}
.box{fill:var(--paper);stroke:var(--line)}.talk{stroke:var(--deep);stroke-width:2}
.edge{fill:none;stroke:var(--mut);stroke-width:1.5}.given{stroke-dasharray:5 4}.tip{fill:var(--mut)}`;
var n = (value) => String(Math.round(value));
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
    `<rect class="box${kind === "conversation" ? " talk" : ""}" x="1" y="1" width="${n(w - 2)}" height="${n(h - 2)}" rx="5"/>`,
    ...titles.map((line, at) => textAt("title", pad, pad / 2 + size + at * step, size, line)),
    ...rest.map((line, at) => textAt("words", pad, top + small + at * less, small, line)),
    "</svg>"
  ].join("");
}
function pathOf(a, b) {
  const [dx, dy] = [b.x + b.w / 2 - a.x - a.w / 2, b.y + b.h / 2 - a.y - a.h / 2];
  const beside = a.x + a.w <= b.x || b.x + b.w <= a.x;
  const [sx, sy] = [Math.sign(dx) || 1, Math.sign(dy) || 1];
  const [x1, y1, x2, y2] = beside ? [a.x + a.w / 2 + sx * a.w / 2, a.y + a.h / 2, b.x + b.w / 2 - sx * b.w / 2, b.y + b.h / 2] : [a.x + a.w / 2, a.y + a.h / 2 + sy * a.h / 2, b.x + b.w / 2, b.y + b.h / 2 - sy * b.h / 2];
  const bend = beside ? [(x1 + x2) / 2, y1, (x1 + x2) / 2, y2] : [x1, (y1 + y2) / 2, x2, (y1 + y2) / 2];
  return `M${n(x1)} ${n(y1)}C${bend.map(n).join(" ")} ${n(x2)} ${n(y2)}`;
}
function mapOf({ project, name, boxes, frames, lines }) {
  const all = [...boxes, ...frames];
  const [left, top] = [Math.min(...all.map(({ x: x2 }) => x2)), Math.min(...all.map(({ y: y2 }) => y2))];
  const [right, bottom] = [Math.max(...all.map(({ x: x2, w: w2 }) => x2 + w2)), Math.max(...all.map(({ y: y2, h: h2 }) => y2 + h2))];
  const scale = Math.min(2.5, Math.max(1, (right - left) / 1400));
  const size = 14 * scale;
  const [x, y] = [left - MARGIN, top - MARGIN - size];
  const [w, h] = [right - x + MARGIN, bottom - y + MARGIN];
  const byId = new Map(boxes.map((box) => [box.id, box]));
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" role="img" width="${n(w)}" height="${n(h)}" viewBox="${n(x)} ${n(y)} ${n(w)} ${n(h)}">`,
    `<title>${safe(project === name ? name : `${project}: ${name}`)}</title>`,
    `<style>${STYLE}
</style>`,
    `<defs><marker id="tip" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path class="tip" d="M0 0L8 4L0 8z"/></marker></defs>`,
    `<rect class="sea" x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}"/>`,
    ...frames.map((frame) => `<rect class="frame" x="${n(frame.x)}" y="${n(frame.y)}" width="${n(frame.w)}" height="${n(frame.h)}" rx="8"/>${linesOf(frame.title, frame.w, size, 1).map((line) => textAt("frame-title", frame.x + 2, frame.y - size * 0.4, size, line)).join("")}`),
    ...lines.map(({ from, to, kind }) => `<path class="edge${kind === "given" ? " given" : ""}" marker-end="url(#tip)" d="${pathOf(byId.get(from), byId.get(to))}"/>`),
    ...boxes.map((box) => boxOf(box, size)),
    "</svg>",
    ""
  ].join(`
`);
}

// src/obsidian.ts
var SHOWN = /\.(md|canvas|base|png|jpe?g|gif|bmp|svg|webp|avif|pdf|mp3|wav|m4a|ogg|3gp|flac|mp4|webm|ogv|mov|mkv)$/i;
var MAX_TEXT2 = 20000;
var LEAST = 60;
var GAP = 8;
var SEEN = /\.(png|jpe?g|gif|bmp|svg|webp|avif|mp4|webm|ogv|mov|mkv)$/i;
var canShow = (path) => SHOWN.test(path) && !path.includes("#") && !path.split("/").some((step) => step.startsWith("."));
var embed = (path) => `![](${encodeURI(path).replace(/[()]/g, (sign) => sign === "(" ? "%28" : "%29")})`;
var plain2 = (title) => title.replace(/\s+/g, " ").trim().replace(/[\\[\]<>*_`#|~=$%^]/g, "\\$&");
var isWeb = (address) => /^https?:\/\//i.test(address);
var block = (text) => {
  const fence = "`".repeat(Math.max(3, ...[...text.matchAll(/`+/g)].map(([one]) => one.length + 1)));
  return `${fence}
${text}
${fence}`;
};
function cardOf(box, all) {
  if (box.path && box.kind !== "link" && canShow(box.path))
    return SEEN.test(box.path) ? { type: "text", text: embed(box.path) } : { type: "file", file: box.path };
  if (box.address && isWeb(box.address))
    return { type: "link", url: box.address };
  const to = box.to === undefined ? undefined : all.get(box.to);
  if (to && to.kind !== "ref")
    return cardOf(to, all);
  const words = box.text && (box.text.length > MAX_TEXT2 ? `${box.text.slice(0, MAX_TEXT2)}\u2026` : box.text);
  if (words && (box.kind === "note" || box.kind === "conversation"))
    return { type: "text", text: words };
  return { type: "text", text: [`**${plain2(box.title)}**`, words && block(words)].filter(Boolean).join(`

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
var placeOf = ({ id, x, y, w }, height) => ({ id, x: Math.round(x), y: Math.round(y), width: Math.round(w), height: Math.round(height) });
function canvasOf({ boxes, frames, lines }) {
  const all = new Map(boxes.map((box) => [box.id, box]));
  const places = new Map(boxes.map((box) => [box.id, placeOf(box, heightOf(box, boxes))]));
  const nodes = [
    ...frames.map((frame) => {
      const { id, ...place } = placeOf(frame, frame.h);
      return { id, type: "group", ...place, label: frame.title };
    }),
    ...boxes.map((box) => nodeOf(places.get(box.id), cardOf(box, all)))
  ];
  const edges = lines.map(({ from, to, kind }) => {
    const [fromSide, toSide] = sidesOf(places.get(from), places.get(to));
    return { id: `${kind} ${from} ${to}`, fromNode: from, fromSide, toNode: to, toSide };
  });
  const list = (name, all2) => `	"${name}":[${all2.length ? `
${all2.map((one) => `		${JSON.stringify(one)}`).join(`,
`)}
	` : ""}]`;
  return `{
${list("nodes", nodes)},
${list("edges", edges)}
}`;
}

// src/export.ts
var FORMATS = {
  obsidian: { end: ".canvas", make: canvasOf },
  excalidraw: { end: ".excalidraw", make: sceneOf },
  map: { end: ".svg", make: mapOf }
};
var run = ({ format, board }) => {
  const { end, make } = FORMATS[format];
  return { files: [{ name: `${board.name}${end}`, text: make(board) }] };
};
var export_default = run;
export {
  export_default as default,
  FORMATS
};
