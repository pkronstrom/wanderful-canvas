import { startsOpen } from "./page/links.ts";
import { type Area, belongs, COLUMN, fits, GRID, ITEM_WIDTH, place, type Rect, shift, stack, USUAL, WIDTH, widthIn } from "./page/layout.ts";
import { lasts } from "./path.ts";
import type { Board, BoardBox, BoardLine } from "./plugin-api.ts";
import { targetOf } from "./ref-link.ts";
import type { ConversationInfo, Exchange, Frame, Item, NodeLayout, Relation, Tint } from "./shared.ts";

/** Characters of one text. Notes and conversations are given whole. */
const MAX_FOUND = 200_000;

/** What is on one canvas, already without what is hidden or removed. `kind` can be one that this file knows nothing of. */
export type OnBoard = {
  project: string;
  name: string;
  part?: boolean;
  conversations: (Pick<ConversationInfo, "id" | "name" | "from"> & { text: string; path?: string })[];
  items: (Pick<Item, "id" | "title" | "text" | "file" | "attached" | "madeBy" | "colour"> & { kind: string; /** Words that were found in it. */ found?: string; path?: string })[];
  exchanges: readonly Pick<Exchange, "id" | "conversationId" | "sent" | "used">[];
  frames: readonly Pick<Frame, "id" | "title" | "colour" | "boxes">[];
  relations?: readonly Pick<Relation, "from" | "to" | "label" | "plain">[];
  layout: ReadonlyMap<string, NodeLayout>;
};

const HEAD = 32;
/** How high a text is on the canvas, more or less. */
const highOf = (text: string, w: number) => HEAD + 20 + 19 * text.slice(0, 5000).split("\n").reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / ((w - 20) / 6.6))), 0);
/** The size where nobody chose one. The page finds it by drawing the box, and does not store it. */
function guess(kind: string, text = "", open: boolean, w: number): number {
  // A link that was not read is one row.
  if (!open || (kind === "link" && !text)) return kind === "conversation" ? 110 : HEAD;
  if (kind === "conversation") return Math.min(USUAL, highOf(text, w));
  if (kind === "note") return Math.min(360, highOf(text, w));
  return kind === "image" ? HEAD + Math.round(w * 0.75) : 150;
}

/** A box as far as its place depends on it. `parent`: the conversation that it stands beside while it has no place. */
type Placed = { id: string; kind: string; text?: string; open: boolean; parent?: string; usual: number };
type Titled = Area & Pick<Frame, "id" | "title" | "colour">;
/** Where boxes and frames are, more or less: the page draws a box to find its height, and that is not stored. `known`: it is. Columns are as high as their boxes. */
function spotsOf(boxes: readonly Placed[], frames: OnBoard["frames"], layout: ReadonlyMap<string, NodeLayout>): { rects: Map<string, Rect>; known: Set<string>; areas: Titled[] } {
  const areas = areasOf(frames, layout);
  const widths = new Map(areas.flatMap((area) => (area.boxes ?? []).map((id) => [id, widthIn(area.w)] as const)));
  const known = new Set<string>();
  const places = boxes.map(({ id, kind, text, open, parent, usual }) => {
    const { x, y, z, ...node }: Partial<NodeLayout> = layout.get(id) ?? {};
    const [mineW, mineH] = open ? [node.w, node.h] : [node.lowW, node.lowH];
    const w = widths.get(id) ?? mineW ?? usual;
    const at = x !== undefined && y !== undefined ? { x, y } : undefined;
    if (at && mineW !== undefined && mineH !== undefined && !widths.has(id)) known.add(id);
    return { id, parent, w, h: mineH ?? guess(kind, text, open, w), at, z };
  });
  const rects = place(places);
  const stacked = areas.map((area) => {
    if (!area.boxes) return area;
    const column = stack(area, area.boxes.filter((id) => rects.has(id)), (id) => rects.get(id)!.h);
    for (const [id, rect] of column.rects) rects.set(id, rect);
    return { ...area, ...column.area };
  });
  return { rects, known, areas: stacked };
}
const openOf = (item: Pick<Item, "id" | "file">, layout: ReadonlyMap<string, NodeLayout>) => layout.get(item.id)?.open ?? startsOpen({ file: item.file } as Item);
const areasOf = (frames: OnBoard["frames"], layout: ReadonlyMap<string, NodeLayout>) => frames.flatMap(({ id, title, colour, boxes }): Titled[] => {
  const { x, y, w, h } = layout.get(id) ?? {};
  return x === undefined || y === undefined || w === undefined || h === undefined ? [] : [{ id, title, ...(colour && { colour }), ...(boxes && { boxes }), x, y, w, h }];
});

/** What is on one canvas, as far as its place depends on it. `text`: of a conversation, only for its height. */
export type OnCanvas = { frames: OnBoard["frames"]; conversations: readonly { id: string; text: string; parent?: string }[]; items: readonly (Pick<Item, "id" | "kind" | "text" | "file"> & { parent?: string })[] };
export type Spots = { rects: ReadonlyMap<string, Rect>; areas: readonly Titled[] };
/** Where everything on a canvas is, more or less, because heights are a guess. */
export function spots({ frames, conversations, items }: OnCanvas, layout: ReadonlyMap<string, NodeLayout>): Spots {
  return spotsOf([
    ...conversations.map((one) => ({ ...one, kind: "conversation", open: layout.get(one.id)?.open ?? true, usual: WIDTH })),
    ...items.map((one) => ({ id: one.id, kind: one.kind, text: one.kind === "note" ? one.text : undefined, parent: one.parent, open: openOf(one, layout), usual: ITEM_WIDTH })),
  ], frames, layout);
}
/** What stands in each frame, for agents. A box near an edge can be told wrong. */
export function framed({ rects, areas }: Spots): { id: string; title: string; colour?: Tint; column?: boolean; boxes: string[] }[] {
  const all = new Map(areas.map((area) => [area.id, area]));
  return areas.map((area) => ({ id: area.id, title: area.title, colour: area.colour, column: !!area.boxes, boxes: belongs(area.id, all, rects) }));
}

/** How many new columns stand beside each other before the next row. */
const IN_A_ROW = 8;
/** Places for new columns: beside each other, where their boxes were, or as near to that as there is room. `least`: what a box may well turn out to be, when that is more than the guess. */
export function roomFor(columns: readonly { id: string; boxes: readonly string[] }[], { rects, areas }: Spots, least: (id: string) => number): NodeLayout[] {
  const moving = new Set(columns.flatMap((one) => one.boxes));
  const from = [...moving].flatMap((id) => rects.get(id) ?? []);
  const start = { x: Math.floor(Math.min(...from.map((one) => one.x)) / GRID) * GRID, y: Math.floor(Math.min(...from.map((one) => one.y)) / GRID) * GRID };
  const wanted: Rect[] = [];
  let y = start.y;
  for (let at = 0; at < columns.length; at += IN_A_ROW) {
    const row = columns.slice(at, at + IN_A_ROW).map(({ boxes }, index) => stack({ x: start.x + index * (COLUMN.w + GRID * 2), y, w: COLUMN.w }, boxes, (id) => Math.max(rects.get(id)!.h, least(id))).area);
    wanted.push(...row);
    y = Math.ceil(Math.max(...row.map((one) => one.y + one.h)) / GRID + 4) * GRID;
  }
  const held = new Set(areas.flatMap((area) => area.boxes ?? []));
  const others = [...[...rects].filter(([id]) => !moving.has(id) && !held.has(id)).map(([, rect]) => rect), ...areas];
  // The title of a column stands above it.
  const by = shift(wanted.map((one) => ({ ...one, y: one.y - GRID * 2, h: one.h + GRID * 2 })), others);
  return columns.map(({ id }, at) => ({ id, x: wanted[at]!.x + by.x, y: wanted[at]!.y + by.y, ...COLUMN }));
}

export const SIDES = ["left", "right", "above", "below"] as const;
export type Side = (typeof SIDES)[number];
/** Where a column or a box stands at a side of another thing. Past whatever is in the way, but always on that side. `least`: as for `roomFor`. */
export function beside(id: string, side: Side, of: string, { rects, areas }: Spots, least: (id: string) => number): { x: number; y: number } {
  const byId = new Map(areas.map((area) => [area.id, area]));
  // With the title that stands above a column or a frame.
  const whole = (one: string): Rect => {
    const area = byId.get(one);
    if (!area) { const rect = rects.get(one)!; return { ...rect, h: Math.max(rect.h, least(one)) }; }
    const more = (area.boxes ?? []).reduce((sum, box) => sum + Math.max(0, least(box) - (rects.get(box)?.h ?? 0)), 0);
    return { ...area, y: area.y - GRID * 2, h: area.h + more + GRID * 2 };
  };
  const held = new Set(areas.flatMap((area) => area.boxes ?? []));
  const others = [...byId.keys(), ...[...rects.keys()].filter((one) => !held.has(one))].filter((one) => one !== id).map(whole);
  const [me, to, gap] = [whole(id), whole(of), GRID * 2];
  const past = (it: Rect) => side === "left" ? { x: Math.floor((it.x - me.w - gap) / GRID) * GRID } : side === "right" ? { x: Math.ceil((it.x + it.w + gap) / GRID) * GRID }
    : side === "above" ? { y: Math.floor((it.y - me.h - gap) / GRID) * GRID } : { y: Math.ceil((it.y + it.h + gap) / GRID) * GRID };
  // The tops of the boxes line up, and not the titles.
  const own = rects.get(id) ?? byId.get(id)!;
  const top = (rects.get(of) ?? byId.get(of)!).y - (own.y - me.y);
  let at: Rect = { ...me, x: to.x, y: top, ...past(to) };
  for (let tries = 0; tries <= others.length; tries++) {
    const inTheWay = others.find((one) => !fits([at], [one], 0, 0));
    if (!inTheWay) break;
    at = { ...at, ...past(inTheWay) };
  }
  return { x: at.x, y: at.y + own.y - me.y };
}

/** One canvas in plain data, for whatever wants to show it elsewhere. No kind of box has to do anything for this. */
export function boardOf({ project, name, part, conversations, items, exchanges, frames, relations = [], layout }: OnBoard): Board {
  const owner = new Map(exchanges.map((one) => [one.id, one.conversationId]));
  const talks = new Set(conversations.map(({ id }) => id));
  const all = new Set([...talks, ...items.map(({ id }) => id)]);
  const ownerOf = (exchange: string | undefined) => { const id = exchange && owner.get(exchange); return id && talks.has(id) ? id : undefined; };

  const boxes = [
    ...conversations.map(({ id, name, from, text, path }) => ({ id, kind: "conversation", title: name || "New conversation", text, path, open: layout.get(id)?.open ?? true, parent: ownerOf(from?.exchange), usual: WIDTH })),
    ...items.map(({ id, kind, title, text, file, found, path, madeBy, colour }) => {
      const to = kind === "ref" ? targetOf(text) : undefined;
      const words = kind === "note" ? text : found;
      const box = to && "box" in to ? (to.answer ? ownerOf(to.answer) : to.box) : undefined;
      return {
        id, kind, title, path, colour, mime: file?.mime, address: kind === "link" ? text : undefined, to: box && all.has(box) ? box : undefined,
        ...(words !== undefined && (kind === "note" || words.length <= MAX_FOUND ? { text: words } : { text: words.slice(0, MAX_FOUND), cut: true as const })),
        open: openOf({ id, file }, layout), parent: ownerOf(madeBy), usual: ITEM_WIDTH,
      };
    }),
  ];
  const { rects, known, areas: every } = spotsOf(boxes, frames, layout);
  const byId = new Map(every.map((area) => [area.id, area]));
  const areas = every.filter((area) => !part || belongs(area.id, byId, rects).length > 0);
  const size = ({ w, h }: Rect) => w * h;
  const frameOf = new Map<string, string>();
  // The smallest comes last and stays, but a column holds its boxes, however high it is.
  for (const area of areas.toSorted((a, b) => Number(!!a.boxes) - Number(!!b.boxes) || size(b) - size(a))) for (const id of belongs(area.id, byId, rects)) frameOf.set(id, area.id);

  const lines: BoardLine[] = [
    ...boxes.flatMap(({ id, kind, parent }): BoardLine[] => (parent && kind === "conversation" ? [{ from: parent, to: id, kind: "branch" }] : [])),
    ...items.flatMap((item) => {
      const maker = ownerOf(item.madeBy);
      const made: BoardLine[] = maker && !item.attached.includes(maker) ? [{ from: maker, to: item.id, kind: "made" }] : [];
      // As on the page: one that lasts and is not connected any more was disconnected. A file is given once, and that stays true.
      const had = lasts(item as Item) ? [] : exchanges.filter((one) => one.sent && one.conversationId !== maker && one.used?.some((used) => used.id === item.id)).map((one) => one.conversationId);
      return [...made, ...[...new Set([...item.attached, ...had])].filter((id) => talks.has(id)).map((to): BoardLine => ({ from: item.id, to, kind: "given" }))];
    }),
  ];

  const ends = new Set([...all, ...areas.map(({ id }) => id)]);
  const drawn = relations.filter(({ from, to }) => ends.has(from) && ends.has(to)).map(({ from, to, label, plain }) => ({ from, to, ...(label && { label }), ...(plain && { plain: true as const }) }));

  return {
    project, name, ...(part && { part }),
    boxes: boxes.map((one, at) => ({ ...one, at })).sort((a, b) => (layout.get(a.id)?.z ?? 0) - (layout.get(b.id)?.z ?? 0) || a.at - b.at).map(({ open, parent: _, usual: __, at: ___, ...box }): BoardBox => {
      const { x, y, w, h } = rects.get(box.id)!;
      const kept = Object.fromEntries(Object.entries(box).filter(([, value]) => value !== undefined)) as typeof box;
      const frame = frameOf.get(box.id);
      return { ...kept, x, y, w, h, ...(!known.has(box.id) && { guessed: true }), ...(!open && { closed: true }), ...(frame && { frame }) };
    }),
    frames: areas.map(({ boxes, ...area }) => ({ ...area, ...(boxes && { column: true as const }) })),
    lines, ...(drawn.length && { relations: drawn }),
  };
}
