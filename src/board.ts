import { startsOpen } from "./page/links.ts";
import { ITEM_WIDTH, place, type Rect, USUAL, WIDTH, within } from "./page/layout.ts";
import { lasts } from "./path.ts";
import type { Board, BoardBox, BoardLine } from "./plugin-api.ts";
import { targetOf } from "./ref-link.ts";
import type { ConversationInfo, Exchange, Frame, Item, NodeLayout } from "./shared.ts";

/** Characters of one text. Notes and conversations are given whole. */
const MAX_FOUND = 200_000;

/** What is on one canvas, already without what is hidden or removed. `kind` can be one that this file knows nothing of. */
export type OnBoard = {
  project: string;
  name: string;
  part?: boolean;
  conversations: (Pick<ConversationInfo, "id" | "name" | "from"> & { text: string; path?: string })[];
  items: (Pick<Item, "id" | "title" | "text" | "file" | "attached" | "madeBy"> & { kind: string; /** Words that were found in it. */ found?: string; path?: string })[];
  exchanges: readonly Pick<Exchange, "id" | "conversationId" | "sent" | "used">[];
  frames: readonly Pick<Frame, "id" | "title">[];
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

/** One canvas in plain data, for whatever wants to show it elsewhere. No kind of box has to do anything for this. */
export function boardOf({ project, name, part, conversations, items, exchanges, frames, layout }: OnBoard): Board {
  const owner = new Map(exchanges.map((one) => [one.id, one.conversationId]));
  const talks = new Set(conversations.map(({ id }) => id));
  const all = new Set([...talks, ...items.map(({ id }) => id)]);
  const ownerOf = (exchange: string | undefined) => { const id = exchange && owner.get(exchange); return id && talks.has(id) ? id : undefined; };

  const boxes = [
    ...conversations.map(({ id, name, from, text, path }) => ({ id, kind: "conversation", title: name || "New conversation", text, path, open: layout.get(id)?.open ?? true, parent: ownerOf(from?.exchange), usual: WIDTH })),
    ...items.map(({ id, kind, title, text, file, found, path, madeBy }) => {
      const to = kind === "ref" ? targetOf(text) : undefined;
      const words = kind === "note" ? text : found;
      const box = to && "box" in to ? (to.answer ? ownerOf(to.answer) : to.box) : undefined;
      return {
        id, kind, title, path, mime: file?.mime, address: kind === "link" ? text : undefined, to: box && all.has(box) ? box : undefined,
        ...(words !== undefined && (kind === "note" || words.length <= MAX_FOUND ? { text: words } : { text: words.slice(0, MAX_FOUND), cut: true as const })),
        open: layout.get(id)?.open ?? startsOpen({ file } as Item), parent: ownerOf(madeBy), usual: ITEM_WIDTH,
      };
    }),
  ].map(({ open, parent, usual, ...box }) => {
    const { x, y, z, ...node }: Partial<NodeLayout> = layout.get(box.id) ?? {};
    const [mineW, mineH] = open ? [node.w, node.h] : [node.lowW, node.lowH];
    const w = mineW ?? usual;
    const at = x !== undefined && y !== undefined ? { x, y } : undefined;
    return { box, open, place: { id: box.id, parent, w, h: mineH ?? guess(box.kind, "text" in box ? box.text : undefined, open, w), at, z }, known: at !== undefined && mineW !== undefined && mineH !== undefined };
  });
  const rects = place(boxes.map((one) => one.place));

  const areas = frames.flatMap(({ id, title }) => {
    const { x, y, w, h } = layout.get(id) ?? {};
    return x === undefined || y === undefined || w === undefined || h === undefined ? [] : [{ id, title, x, y, w, h }];
  }).filter((area) => !part || within(area, rects).length > 0);
  const size = ({ w, h }: Rect) => w * h;
  const frameOf = new Map<string, string>();
  // The smallest comes last and stays.
  for (const area of areas.toSorted((a, b) => size(b) - size(a))) for (const id of within(area, rects)) frameOf.set(id, area.id);

  const lines: BoardLine[] = [
    ...boxes.flatMap(({ box, place: { parent } }): BoardLine[] => (parent && box.kind === "conversation" ? [{ from: parent, to: box.id, kind: "branch" }] : [])),
    ...items.flatMap((item) => {
      const maker = ownerOf(item.madeBy);
      const made: BoardLine[] = maker && !item.attached.includes(maker) ? [{ from: maker, to: item.id, kind: "made" }] : [];
      // As on the page: one that lasts and is not connected any more was disconnected. A file is given once, and that stays true.
      const had = lasts(item as Item) ? [] : exchanges.filter((one) => one.sent && one.conversationId !== maker && one.used?.some((used) => used.id === item.id)).map((one) => one.conversationId);
      return [...made, ...[...new Set([...item.attached, ...had])].filter((id) => talks.has(id)).map((to): BoardLine => ({ from: item.id, to, kind: "given" }))];
    }),
  ];

  return {
    project, name, ...(part && { part }),
    boxes: boxes.map((one, at) => ({ ...one, at })).sort((a, b) => (a.place.z ?? 0) - (b.place.z ?? 0) || a.at - b.at).map(({ box, open, known }): BoardBox => {
      const { x, y, w, h } = rects.get(box.id)!;
      const kept = Object.fromEntries(Object.entries(box).filter(([, value]) => value !== undefined)) as typeof box;
      const frame = frameOf.get(box.id);
      return { ...kept, x, y, w, h, ...(!known && { guessed: true }), ...(!open && { closed: true }), ...(frame && { frame }) };
    }),
    frames: areas,
    lines,
  };
}
