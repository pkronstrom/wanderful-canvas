// @bun
// src/text.ts
var safe = (text) => text.toWellFormed().replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
var plain = (text) => text.slice(0, 3000).replace(/^---\n[^]*?\n---\n/, "").replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/^\s*(```.*|[#>]+\s|[-*+]\s|\d+\.\s)/gm, "").replace(/\*\*|__|`/g, "").replace(/\*(\S[^*\n]*)\*/g, "$1").replace(/\s+/g, " ").trim();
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
function wordsOf({ title, text, address, closed }) {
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
  const words = wordsOf(box);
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

// src/export.ts
var run = ({ board }) => ({ files: [{ name: `${board.name}.svg`, text: mapOf(board) }] });
var export_default = run;
export {
  export_default as default
};
