import type { Board, BoardArea, BoardBox, BoardColour } from "../../../src/plugin-api.ts";
import { OBSIDIAN } from "./colours.ts";

/** A board in the form of JSON Canvas 1.0, https://jsoncanvas.org/spec/1.0/ */
type Place = { id: string; x: number; y: number; width: number; height: number; color?: string };
type Card = { type: "file"; file: string } | { type: "link"; url: string } | { type: "text"; text: string };
type Side = "top" | "right" | "bottom" | "left";

/** What Obsidian shows. Of other files it knows nothing, not even that they are there. */
const SHOWN = /\.(md|canvas|base|png|jpe?g|gif|bmp|svg|webp|avif|pdf|mp3|wav|m4a|ogg|3gp|flac|mp4|webm|ogv|mov|mkv)$/i;
const MAX_TEXT = 20_000;
/** A lower card shows nothing. */
const LEAST = 60;
const GAP = 8;

/** Obsidian gives a card of these their true proportions and saves the board, which would look like a change by the user. In a text card it leaves them alone. */
const SEEN = /\.(png|jpe?g|gif|bmp|svg|webp|avif|mp4|webm|ogv|mov|mkv)$/i;
/** Obsidian does not look above its vault, or in folders that start with a dot, and takes what follows # for a heading in the file. */
const canShow = (path: string) => SHOWN.test(path) && !path.includes("#") && !path.split("/").some((step) => step.startsWith("."));
const embed = (path: string) => `![](${encodeURI(path).replace(/[()]/g, (sign) => (sign === "(" ? "%28" : "%29"))})`;
const plain = (title: string) => title.replace(/\s+/g, " ").trim().replace(/[\\[\]<>*_`#|~=$%^]/g, "\\$&");
const isWeb = (address: string) => /^https?:\/\//i.test(address);

/** Words that are no Markdown stand in a block, with a fence that is longer than any in them. */
const block = (text: string) => {
  const fence = "`".repeat(Math.max(3, ...[...text.matchAll(/`+/g)].map(([one]) => one.length + 1)));
  return `${fence}\n${text}\n${fence}`;
};

function cardOf(box: BoardBox, all: ReadonlyMap<string, BoardBox>): Card {
  if (box.path && box.kind !== "link" && canShow(box.path)) return SEEN.test(box.path) ? { type: "text", text: embed(box.path) } : { type: "file", file: box.path };
  if (box.address && isWeb(box.address)) return { type: "link", url: box.address };
  // What a reference points to can be a reference too, but only one step is followed.
  const to = box.to === undefined ? undefined : all.get(box.to);
  if (to && to.kind !== "ref") return cardOf(to, all);
  const words = box.text && (box.text.length > MAX_TEXT ? `${box.text.slice(0, MAX_TEXT)}…` : box.text);
  if (words && (box.kind === "note" || box.kind === "conversation")) return { type: "text", text: words };
  return { type: "text", text: [`**${plain(box.title)}**`, words && block(words)].filter(Boolean).join("\n\n") };
}

const beside = (a: BoardArea, b: BoardArea) => a.x < b.x + b.w && b.x < a.x + a.w;
/** Its height, but never over what stands below it: many heights are only worked out, and low boxes are made higher to show something. */
function heightOf(box: BoardBox, boxes: readonly BoardBox[]): number {
  const wanted = Math.max(LEAST, box.h);
  // What lies on it on the canvas may do so here.
  const below = boxes.filter((one) => one !== box && beside(one, box) && one.y >= box.y + (box.guessed ? Math.min(box.h, LEAST) / 2 : box.h));
  const room = Math.min(...below.map((one) => one.y)) - GAP - box.y;
  return Math.max(20, Math.min(wanted, room));
}

const middle = ({ x, y, width, height }: Place) => [x + width / 2, y + height / 2] as const;
/** The sides that look at each other. */
function sidesOf(from: Place, to: Place): [Side, Side] {
  const [[ax, ay], [bx, by]] = [middle(from), middle(to)];
  // Beside each other wherever there is room between them, as Wanderful draws it.
  if (from.x + from.width <= to.x) return ["right", "left"];
  if (to.x + to.width <= from.x) return ["left", "right"];
  return by === ay ? (bx >= ax ? ["right", "left"] : ["left", "right"]) : by > ay ? ["bottom", "top"] : ["top", "bottom"];
}

/** In the order in which Obsidian writes it. It saves a board that is only looked at when a single sign would be different. */
const nodeOf = ({ id, ...place }: Place, { type, ...what }: Card) => ({ id, type, ...what, ...place });
const placeOf = ({ id, x, y, w, colour }: BoardArea & { id: string; colour?: BoardColour }, height: number): Place => ({ id, x: Math.round(x), y: Math.round(y), width: Math.round(w), height: Math.round(height), ...(colour && { color: OBSIDIAN[colour] }) });

export function canvasOf({ boxes, frames, lines, relations = [] }: Board): string {
  const all = new Map(boxes.map((box) => [box.id, box]));
  const places = new Map(boxes.map((box) => [box.id, placeOf(box, heightOf(box, boxes))]));
  const nodes = [
    // The first ones lie under the others.
    ...frames.map((frame) => { const { id, ...place } = placeOf(frame, frame.h); return { id, type: "group", ...place, label: frame.title }; }),
    ...boxes.map((box) => nodeOf(places.get(box.id)!, cardOf(box, all))),
  ];
  const edges = lines.map(({ from, to, kind }) => {
    const [fromSide, toSide] = sidesOf(places.get(from)!, places.get(to)!);
    return { id: `${kind} ${from} ${to}`, fromNode: from, fromSide, toNode: to, toSide };
  });
  const ends = new Map([...frames.map((frame) => [frame.id, placeOf(frame, frame.h)] as const), ...places]);
  const drawn = relations.flatMap(({ from, to, label, plain }) => {
    const [a, b] = [ends.get(from), ends.get(to)];
    if (!a || !b) return [];
    const [fromSide, toSide] = sidesOf(a, b);
    return [{ id: `related ${from} ${to}`, fromNode: from, fromSide, toNode: to, toSide, ...(plain && { toEnd: "none" }), ...(label && { label }) }];
  });
  // One in each line, also as Obsidian writes it.
  const list = (name: string, all: object[]) => `\t"${name}":[${all.length ? `\n${all.map((one) => `\t\t${JSON.stringify(one)}`).join(",\n")}\n\t` : ""}]`;
  return `{\n${list("nodes", nodes)},\n${list("edges", [...edges, ...drawn])}\n}`;
}
