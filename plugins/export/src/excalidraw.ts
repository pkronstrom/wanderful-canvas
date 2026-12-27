import type { Board, BoardArea, BoardBox } from "../../../src/plugin-api.ts";
import { LIGHT, STRONG } from "./colours.ts";
import { roomy } from "./roomy.ts";
import { linesOf, readable } from "./text.ts";

/** A board as an Excalidraw file. It shows no Markdown, so all words are plain. Each box has one text, which wraps again when the user changes it. */
const [SIZE, STEP, PAD] = [14, 1.25, 10];
const MAX_TEXT = 6000;

/** Excalidraw draws from a number for each shape. The same one each time, so the file stays the same. */
const seedOf = (id: string) => [...id].reduce((sum, sign) => (Math.imul(sum, 31) + sign.codePointAt(0)!) & 0x7fffffff, 7) || 1;

function wordsOf({ title, text, address, closed }: BoardBox): string {
  if (closed) return title;
  const words = readable(text ?? "");
  const rest = words.startsWith(title) ? words.slice(title.length).trim() : words;
  return [title, rest.length > MAX_TEXT ? `${rest.slice(0, MAX_TEXT)}…` : rest || address].filter(Boolean).join("\n\n");
}
const wrapped = (words: string, w: number) => words.split("\n").flatMap((line) => (line.trim() ? linesOf(line, w - 2 * PAD, SIZE, Infinity) : [""]));

const base = (id: string, type: string, place: { x: number; y: number; width: number; height: number }) => ({
  id, type, ...place, angle: 0, strokeColor: "#1e1e1e", backgroundColor: "transparent", fillStyle: "solid", strokeWidth: 1, strokeStyle: "solid", roughness: 0, opacity: 100,
  groupIds: [], frameId: null as string | null, roundness: null as { type: number } | null, seed: seedOf(id), version: 1, versionNonce: seedOf(`${id} `), isDeleted: false, boundElements: null as { id: string; type: string }[] | null, updated: 1, link: null as string | null, locked: false,
});
const round = (value: number) => Math.round(value);

export function sceneOf(given: Board): string {
  const words = new Map(given.boxes.map((box) => [box.id, wordsOf(box)]));
  const { boxes, frames, lines, relations = [] } = roomy(given, (box) => wrapped(words.get(box.id)!, box.w).length * SIZE * STEP + 2 * PAD);
  const byId = new Map<string, BoardArea & { id: string }>([...frames, ...boxes].map((one) => [one.id, one]));
  const all: { from: string; to: string; kind: string; label?: string; plain?: true }[] = [...lines, ...relations.map((one) => ({ ...one, kind: "related" }))];
  const arrows = all.flatMap((line) => { const [a, b] = [byId.get(line.from), byId.get(line.to)]; return a && b ? [{ ...line, id: `${line.kind} ${line.from} ${line.to}`, a, b }] : []; });

  const shapes = boxes.flatMap((box) => {
    const { id, x, y, w, h, kind, address, colour } = box;
    // A frame cuts off what goes over its edge, so only what is wholly inside belongs to it.
    const frame = frames.filter((one) => x >= one.x && y >= one.y && x + w <= one.x + one.w && y + h <= one.y + one.h).sort((a, b) => a.w * a.h - b.w * b.h)[0]?.id ?? null;
    const rows = wrapped(words.get(id)!, w);
    const text = `${id} text`;
    return [
      {
        ...base(id, "rectangle", { x: round(x), y: round(y), width: round(w), height: round(h) }), frameId: frame, roundness: { type: 3 }, backgroundColor: colour ? LIGHT[colour] : "#ffffff",
        ...(kind === "conversation" && { strokeColor: "#2f9e44", strokeWidth: 2 }), link: address && /^https?:\/\//i.test(address) ? address : null,
        boundElements: [{ id: text, type: "text" }, ...arrows.filter(({ a, b }) => a.id === id || b.id === id).map((one) => ({ id: one.id, type: "arrow" }))],
      },
      {
        ...base(text, "text", { x: round(x + PAD), y: round(y + PAD), width: round(w - 2 * PAD), height: round(rows.length * SIZE * STEP) }), frameId: frame,
        text: rows.join("\n"), originalText: words.get(id)!, fontSize: SIZE, fontFamily: 2, textAlign: "left", verticalAlign: "top", containerId: id, lineHeight: STEP, autoResize: true,
      },
    ];
  });
  const joined = arrows.flatMap(({ id, kind, a, b, label, plain }) => {
    const beside = a.x + a.w <= b.x || b.x + b.w <= a.x;
    const [sx, sy] = [b.x + b.w / 2 >= a.x + a.w / 2 ? 1 : -1, b.y + b.h / 2 >= a.y + a.h / 2 ? 1 : -1];
    // The middle of the sides that look at each other, as parts of the box.
    const [from, to] = beside ? [[(1 + sx) / 2, 0.5], [(1 - sx) / 2, 0.5]] : [[0.5, (1 + sy) / 2], [0.5, (1 - sy) / 2]];
    const [x1, y1, x2, y2] = [a.x + a.w * from![0]!, a.y + a.h * from![1]!, b.x + b.w * to![0]!, b.y + b.h * to![1]!].map(round) as [number, number, number, number];
    const bound = (elementId: string, fixedPoint: number[]) => ({ elementId, fixedPoint, focus: 0, gap: 1, mode: "orbit" });
    // Words on an arrow are a text of their own, which the arrow holds in its middle.
    const [text, width] = [`${id} text`, label ? Math.ceil(label.length * SIZE * 0.55) : 0];
    const arrow = {
      ...base(id, "arrow", { x: x1, y: y1, width: Math.abs(x2 - x1), height: Math.abs(y2 - y1) }), strokeColor: "#868e96", strokeStyle: kind === "given" ? "dashed" : "solid", roundness: { type: 2 },
      points: [[0, 0], [x2 - x1, y2 - y1]], startBinding: bound(a.id, from!), endBinding: bound(b.id, to!), startArrowhead: null, endArrowhead: plain ? null : "arrow", elbowed: false, ...(label && { boundElements: [{ id: text, type: "text" }] }),
    };
    if (!label) return [arrow];
    return [arrow, {
      ...base(text, "text", { x: round((x1 + x2 - width) / 2), y: round((y1 + y2 - SIZE * STEP) / 2), width, height: round(SIZE * STEP) }),
      text: label, originalText: label, fontSize: SIZE, fontFamily: 2, textAlign: "center", verticalAlign: "middle", containerId: id, lineHeight: STEP, autoResize: true,
    }];
  });
  // A frame comes after what is in it.
  const areas = frames.map(({ id, title, x, y, w, h, colour }) => ({
    ...base(id, "frame", { x: round(x), y: round(y), width: round(w), height: round(h) }), strokeColor: colour ? STRONG[colour] : "#bbb", name: title,
    ...(arrows.some(({ a, b }) => a.id === id || b.id === id) && { boundElements: arrows.filter(({ a, b }) => a.id === id || b.id === id).map((one) => ({ id: one.id, type: "arrow" })) }),
  }));
  return `${JSON.stringify({ type: "excalidraw", version: 2, source: "Wanderful", elements: [...joined, ...shapes, ...areas], appState: { viewBackgroundColor: "#ffffff" }, files: {} }, null, 1)}\n`;
}
