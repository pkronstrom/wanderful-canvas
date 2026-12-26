// @bun
// src/canvas.ts
var SHOWN = /\.(md|canvas|base|png|jpe?g|gif|bmp|svg|webp|avif|pdf|mp3|wav|m4a|ogg|3gp|flac|mp4|webm|ogv|mov|mkv)$/i;
var MAX_TEXT = 20000;
var LEAST = 60;
var GAP = 8;
var SEEN = /\.(png|jpe?g|gif|bmp|svg|webp|avif|mp4|webm|ogv|mov|mkv)$/i;
var canShow = (path) => SHOWN.test(path) && !path.includes("#") && !path.split("/").some((step) => step.startsWith("."));
var embed = (path) => `![](${encodeURI(path).replace(/[()]/g, (sign) => sign === "(" ? "%28" : "%29")})`;
var plain = (title) => title.replace(/\s+/g, " ").trim().replace(/[\\[\]<>*_`#|~=$%^]/g, "\\$&");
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
  const words = box.text && (box.text.length > MAX_TEXT ? `${box.text.slice(0, MAX_TEXT)}\u2026` : box.text);
  if (words && (box.kind === "note" || box.kind === "conversation"))
    return { type: "text", text: words };
  return { type: "text", text: [`**${plain(box.title)}**`, words && block(words)].filter(Boolean).join(`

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
var run = ({ board }) => ({ files: [{ name: `${board.name}.canvas`, text: canvasOf(board) }] });
var export_default = run;
export {
  export_default as default
};
