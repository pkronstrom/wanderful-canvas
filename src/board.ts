import { startsOpen } from "./page/links.ts";
import { type Area, belongs, ITEM_WIDTH, place, type Rect, stack, USUAL, WIDTH, widthIn } from "./page/layout.ts";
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

/** What stands in each frame, for agents. A box near an edge can be told wrong, because heights are a guess. `text`: of a conversation, only for its height. */
export function framed(
  frames: OnBoard["frames"], conversations: readonly { id: string; text: string; parent?: string }[], items: readonly (Pick<Item, "id" | "kind" | "text" | "file"> & { parent?: string })[], layout: ReadonlyMap<string, NodeLayout>,
): { id: string; title: string; colour?: Tint; column?: boolean; boxes: string[] }[] {
  const { rects, areas } = spotsOf([
    ...conversations.map((one) => ({ ...one, kind: "conversation", open: layout.get(one.id)?.open ?? true, usual: WIDTH })),
    ...items.map((one) => ({ id: one.id, kind: one.kind, text: one.kind === "note" ? one.text : undefined, parent: one.parent, open: openOf(one, layout), usual: ITEM_WIDTH })),
  ], frames, layout);
  const all = new Map(areas.map((area) => [area.id, area]));
  return areas.map((area) => ({ id: area.id, title: area.title, colour: area.colour, column: !!area.boxes, boxes: belongs(area.id, all, rects) }));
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
