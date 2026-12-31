import type { ItemKind, MapState, NodeLayout, Tint } from "../shared.ts";
import { type Box, COLUMN, ITEM_WIDTH, place, type Rect, stack, WIDTH } from "./layout.ts";
import { startsOpen } from "./links.ts";
import { parentOf } from "./model.ts";

/** One thing on the small picture of a canvas. */
export type Shape = Rect & { id: string; what: "frame" | "conversation" | ItemKind; tint?: Tint };

const ROW = 36;
/** As high as a box of words gets by itself. */
const MOST = 364;
/** What a box of words comes to, as nobody measures the boxes of a canvas that is not open. */
const wordsHigh = (text: string, w: number) => ROW + 24 + text.split("\n").reduce((rows, line) => rows + Math.max(1, Math.ceil((line.length * 7) / w)), 0) * 19;

/** What is on a canvas and where, without the words. Those in the back come first. */
export function smallOf(state: MapState, tab: string): Shape[] {
  const nodes = new Map(state.layout.map((node) => [node.id, node]));
  const on = (one: { tab: string; removed: boolean }) => one.tab === tab && !one.removed;
  const size = (node: NodeLayout | undefined, usual: number, open: boolean, high: (w: number) => number) => {
    const w = (open ? node?.w : node?.lowW) ?? usual;
    return { w, h: open ? high(w) : ROW };
  };
  const at = (node?: NodeLayout) => (node?.x === undefined || node.y === undefined ? undefined : { x: node.x, y: node.y });
  const shapes = new Map<string, Pick<Shape, "what" | "tint">>();
  const boxes: Box[] = [];
  for (const one of state.conversations.filter(on)) {
    const node = nodes.get(one.id);
    shapes.set(one.id, { what: "conversation" });
    boxes.push({ id: one.id, parent: parentOf(one, state.exchanges), z: node?.z, at: at(node), ...size(node, WIDTH, node?.open ?? true, () => node?.h ?? 280) });
  }
  for (const one of state.items.filter(on)) {
    const node = nodes.get(one.id);
    shapes.set(one.id, { what: one.kind, tint: one.colour });
    const high = (w: number) => (one.kind !== "note" ? node?.h ?? (one.kind === "link" || one.kind === "ref" ? 110 : 240) : node?.roomy && node.h ? node.h : Math.min(node?.h ?? MOST, wordsHigh(one.text, w)));
    boxes.push({ id: one.id, parent: one.madeBy && state.exchanges.find((it) => it.id === one.madeBy)?.conversationId, z: node?.z, at: at(node), ...size(node, ITEM_WIDTH, node?.open ?? startsOpen(one), high) });
  }
  const rects = place(boxes);
  const areas: Shape[] = [];
  for (const { id, boxes: held, colour } of state.frames.filter(on)) {
    const { x, y, w, h } = nodes.get(id) ?? {};
    if (x === undefined || y === undefined) continue;
    const column = held && stack({ x, y, w: w ?? COLUMN.w }, held.filter((one) => rects.has(one)), (one) => rects.get(one)!.h);
    for (const [one, rect] of column?.rects ?? []) rects.set(one, rect);
    const { boxes: _, ...area } = column?.area ?? { x, y, w: w ?? COLUMN.w, h: h ?? COLUMN.h, boxes: undefined };
    areas.push({ ...area, id, what: "frame", tint: colour });
  }
  // A frame in a frame lies on it, and boxes lie as they do there.
  areas.sort((a, b) => b.w * b.h - a.w * a.h);
  const layer = new Map(boxes.map(({ id, z }) => [id, z ?? 0]));
  return [...areas, ...[...rects].map(([id, rect]): Shape => ({ ...rect, id, ...shapes.get(id)! })).sort((a, b) => layer.get(a.id)! - layer.get(b.id)!)];
}
