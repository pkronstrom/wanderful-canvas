/** Where things go on the map. Plain arithmetic: no page, no conversations. */
export type Rect = { x: number; y: number; w: number; h: number };
export type Box = { id: string; parent?: string; w: number; h: number; at?: { x: number; y: number }; /** Its layer, see `NodeLayout`. */ z?: number };

/** Of a box that nobody sized: a conversation, and anything else. */
export const WIDTH = 330;
export const ITEM_WIDTH = 250;
/** As high as a conversation gets by itself. */
export const USUAL = 430;
const BESIDE = 110;
/** Between boxes that make room by themselves. */
const GAP = 12;
/** The least there has to be between boxes. Small enough that collapsed ones fit on every second line of the grid. */
const LEAST = 8;

const touches = (a: Rect, b: Rect, gap = LEAST) =>
  a.x < b.x + b.w + gap && a.x + a.w + gap > b.x && a.y < b.y + b.h + gap && a.y + a.h + gap > b.y;

/** Moves `rect` down until it is free of `others`. */
export function clear(rect: Rect, others: Rect[]): Rect {
  const placed = { ...rect };
  for (let tries = 0; tries <= others.length * 2; tries++) {
    const other = others.find((item) => touches(placed, item));
    if (!other) break;
    placed.y = other.y + other.h + GAP;
  }
  return placed;
}

/** How far from the corner of a box a finger may be to take hold of it, in pixels on the screen, so also when the map is small. */
const REACH = 24;
/** Whether a finger at `x` and `y` takes a box by its lower right corner. `chosen`: also from just outside it. */
export function atCorner(rect: Rect, { x, y }: { x: number; y: number }, zoom: number, chosen: boolean): boolean {
  const out = chosen ? REACH / zoom : 0;
  // Most of a very small box is still for moving the map and for choosing it.
  const inside = (size: number) => Math.min(REACH / zoom, size / (chosen ? 2 : 3));
  const [right, below] = [x - rect.x - rect.w, y - rect.y - rect.h];
  return right <= out && below <= out && right >= -inside(rect.w) && below >= -inside(rect.h);
}

/** Sent to the back: others may lie on it, so it is in nobody's way. */
export const isBackground = (z: number | undefined) => z !== undefined && z < 0;
/** Its place in the stack on the page. Ordinary boxes have those that the styles give them, from 0 to 6, and what lies over all boxes starts at a million. */
export const zIndexOf = (z: number | undefined) => (!z ? undefined : z < 0 ? z : 10 + z);
/** What waits for the user's answer lies over all other boxes until it has it. */
export const WAITS = 900_000;
/** Whether one box covers any of another. */
export const covers = (a: Rect, b: Rect) => touches(a, b, 0);
/** Whether a box was put right on another, and not only a little too close: over more than a square of the grid, or half of a small box. */
export function isOn(a: Rect, b: Rect): boolean {
  const over = (side: "x" | "y", size: "w" | "h") => Math.min(a[side] + a[size], b[side] + b[size]) - Math.max(a[side], b[side]) > Math.min(GRID, a[size] / 2, b[size] / 2);
  return over("x", "w") && over("y", "h");
}

/** The boxes from the lowest to the highest. In the same layer, the later one in `boxes` is higher, as on the page. */
const stacked = (boxes: readonly { id: string; z?: number }[]) => boxes.map((box, i) => ({ ...box, i })).sort((a, b) => (a.z ?? 0) - (b.z ?? 0) || a.i - b.i);
/** New layers for `ids`, over or under all other boxes. Among themselves they keep their order. */
export function restack(ids: ReadonlySet<string>, boxes: readonly { id: string; z?: number }[], to: "front" | "back"): Map<string, number> {
  const mine = stacked(boxes).filter((box) => ids.has(box.id));
  const others = boxes.filter((box) => !ids.has(box.id)).map((box) => box.z ?? 0);
  const first = to === "front" ? Math.max(0, ...others) + 1 : Math.min(0, ...others) - mine.length;
  return new Map(mine.map((box, i) => [box.id, first + i]));
}
/**
 * The layers of boxes that were put down at `moved`. What is put on another box lies over it from then on, but what other
 * boxes lay on before does not come up through them. Alone on free ground, a box is an ordinary one again.
 */
export function putDown(moved: ReadonlyMap<string, Rect>, before: ReadonlyMap<string, Rect>, boxes: readonly { id: string; z?: number }[]): Map<string, number | undefined> {
  const height = new Map(stacked(boxes).map((box, i) => [box.id, i]));
  const others = boxes.filter((box) => !moved.has(box.id) && before.has(box.id));
  const [now, had] = [[...moved], (id: string) => before.get(id)];
  const under = others.some(({ id }) => now.some(([one, rect]) => height.get(id)! > height.get(one)! && covers(rect, had(id)!) && !!had(one) && covers(had(one)!, had(id)!)));
  const fresh = others.some(({ id, z }) => !isBackground(z) && now.some(([one, rect]) => covers(rect, had(id)!) && !(had(one) && covers(had(one)!, had(id)!))));
  const front = restack(new Set(moved.keys()), boxes, "front");
  return new Map(now.map(([id, rect]) => {
    const z = boxes.find((box) => box.id === id)?.z;
    if (isBackground(z)) return [id, z];
    if (!others.some((box) => covers(rect, had(box.id)!)) && !now.some(([other, at]) => other !== id && covers(rect, at))) return [id, undefined];
    return [id, fresh && !under ? front.get(id) : (z ?? 0)];
  }));
}
/** The boxes that lie on another one or under it. */
export function piled(boxes: ReadonlyMap<string, Rect>): Set<string> {
  const all = [...boxes];
  return new Set(all.flatMap(([id, rect]) => (all.some(([other, at]) => other !== id && covers(rect, at)) ? [id] : [])));
}

/** The free place closest to where `rect` was dropped, in any direction, so that nothing else has to move. */
/** The size of the squares that boxes line up with. What is placed by itself always uses these. */
export const GRID = 24;
/** `step`: smaller squares, when the user chose them. */
export const toGrid = (at: number, step = GRID) => Math.round(at / step) * step;
/** The closest corner of the grid where a box is not in the way of another. Where it is, when there is none close by. */
export function snapped(rect: Rect, others: Rect[], step = GRID): Rect {
  const far = (2 * GRID) / step;
  const steps = Array.from({ length: 2 * far + 1 }, (_, i) => (i - far) * step);
  const spots = steps.flatMap((dx) => steps.map((dy) => ({ ...rect, x: toGrid(rect.x, step) + dx, y: toGrid(rect.y, step) + dy })));
  const away = (at: Rect) => Math.hypot(at.x - rect.x, at.y - rect.y);
  return spots.sort((a, b) => away(a) - away(b)).find((at) => !others.some((item) => touches(at, item))) ?? rect;
}
/** How far boxes that move as one have to go on so that none is in the way of another. In steps of the grid, the nearest first. */
/** Whether there is room for these when they go this far. */
export const fits = (moving: Rect[], others: Rect[], x: number, y: number) => !moving.some((box) => others.some((item) => touches({ ...box, x: box.x + x, y: box.y + y }, item)));
export function shift(moving: Rect[], others: Rect[]): { x: number; y: number } {
  const free = (x: number, y: number) => fits(moving, others, x, y);
  if (free(0, 0)) return { x: 0, y: 0 };
  for (let far = 1; far <= 40; far++) {
    const spots: { x: number; y: number }[] = [];
    for (let a = -far; a <= far; a++) for (const [x, y] of [[a, -far], [a, far], [-far, a], [far, a]] as const) spots.push({ x: x * GRID, y: y * GRID });
    const spot = spots.sort((a, b) => Math.hypot(a.x, a.y) - Math.hypot(b.x, b.y)).find(({ x, y }) => free(x, y));
    if (spot) return spot;
  }
  // No room around here: below everything.
  return { x: 0, y: Math.ceil((Math.max(...others.map((item) => item.y + item.h)) + GAP - Math.min(...moving.map((box) => box.y))) / GRID) * GRID };
}
type Side = "x" | "y";
const sizeOf = { x: "w", y: "h" } as const;
const along = (boxes: ReadonlyMap<string, Rect>, side: Side) => [...boxes].sort(([, a], [, b]) => a[side] - b[side]);
/** Puts boxes in one line at their first edge: `x` one below the other, `y` beside each other. They go on only where they would lie on each other. */
export function align(boxes: ReadonlyMap<string, Rect>, edge: Side): Map<string, Rect> {
  const to = Math.min(...[...boxes.values()].map((box) => box[edge]));
  const [other, done] = [edge === "x" ? "y" : "x", new Map<string, Rect>()] as const;
  for (const [id, box] of along(boxes, other)) {
    // What lay on each other before may do so after.
    const free = Math.max(-Infinity, ...[...done].flatMap(([one, at]) => (covers(boxes.get(one)!, box) ? [] : [at[other] + at[sizeOf[other]] + LEAST])));
    done.set(id, { ...box, [edge]: to, [other]: box[other] < free ? Math.ceil(free / GRID) * GRID : box[other] });
  }
  return done;
}
/** The same room between boxes, from the first to the last. Where there is too little, the last ones go further. */
export function spread(boxes: ReadonlyMap<string, Rect>, side: Side): Map<string, Rect> {
  const order = along(boxes, side);
  const size = sizeOf[side];
  const [from, to] = [order[0]![1][side], Math.max(...order.map(([, box]) => box[side] + box[size]))];
  const room = Math.max(GAP, (to - from - order.reduce((sum, [, box]) => sum + box[size], 0)) / (order.length - 1));
  let next = from;
  return new Map(order.map(([id, box]) => {
    const at = { ...box, [side]: Math.round(next) };
    next += box[size] + room;
    return [id, at];
  }));
}

/** What stands in an area: every box with its middle in it. */
export function within(area: Rect, boxes: ReadonlyMap<string, Rect>): string[] {
  const inside = (x: number, y: number) => x >= area.x && x <= area.x + area.w && y >= area.y && y <= area.y + area.h;
  return [...boxes].flatMap(([id, box]) => (inside(box.x + box.w / 2, box.y + box.h / 2) ? [id] : []));
}
/** A titled area. With `boxes` it is a column, see `Frame`. */
export type Area = Rect & { boxes?: readonly string[] };
/** Around the boxes of a column. */
const PAD = 12;
/** How wide a new column is, and how high one is without boxes. */
export const COLUMN = { w: GRID * 12, h: GRID * 4 };
/** How wide each box in a column is. */
export const widthIn = (column: number) => column - 2 * PAD;
/** Puts the boxes of a column below each other, and gives it the height that they need. */
export function stack({ x, y, w }: Pick<Rect, "x" | "y" | "w">, boxes: readonly string[], heightOf: (id: string) => number): { area: Area; rects: Map<string, Rect> } {
  const rects = new Map<string, Rect>();
  let next = y + PAD;
  for (const id of boxes) {
    const h = heightOf(id);
    rects.set(id, { x: x + PAD, y: next, w: widthIn(w), h });
    next += h + GAP;
  }
  return { area: { x, y, w, h: boxes.length ? next - GAP + PAD - y : COLUMN.h, boxes }, rects };
}
/** Where a box that is let go at `y` comes to stand in a column: before which of `boxes`, and the height of the line that shows it. */
export function landing(area: Area, boxes: readonly string[], rects: ReadonlyMap<string, Rect>, y: number): { index: number; y: number } {
  const all = boxes.map((id) => rects.get(id)!);
  const index = all.filter((box) => box.y + box.h / 2 < y).length;
  const [above, below] = [all[index - 1], all[index]];
  return { index, y: below ? below.y - GAP / 2 : above ? above.y + above.h + GAP / 2 : area.y + PAD };
}
/** What belongs to an area. To a column its boxes, and to a frame what stands in it, with all of each column that begins in it. */
export function belongs(id: string, areas: ReadonlyMap<string, Area>, rects: ReadonlyMap<string, Rect>): string[] {
  const area = areas.get(id)!;
  if (area.boxes) return [...area.boxes];
  const columns = [...areas].filter(([, one]) => one.boxes);
  const held = new Set(columns.flatMap(([, one]) => one.boxes!));
  return [...within(area, new Map([...rects].filter(([one]) => !held.has(one)))), ...columns.flatMap(([, one]) => (begins(area, one) ? one.boxes! : []))];
}
/** Whether the top of a column is in a frame. How far down it goes changes with its boxes. */
export const begins = (area: Rect, column: Rect) => within(area, new Map([["", { ...column, h: PAD }]])).length > 0;
/** Whether all of `box` is in `area`. */
export const holds = (area: Rect, box: Rect) => box.x >= area.x && box.y >= area.y && box.x + box.w <= area.x + area.w && box.y + box.h <= area.y + area.h;
/** The area around boxes, on the grid and with some room at the edges. */
export function around(boxes: Rect[]): Rect {
  const down = (at: number) => Math.floor(at / GRID - 1) * GRID;
  const up = (at: number) => Math.ceil(at / GRID + 1) * GRID;
  const [x, y] = [down(Math.min(...boxes.map((box) => box.x))), down(Math.min(...boxes.map((box) => box.y)))];
  return { x, y, w: up(Math.max(...boxes.map((box) => box.x + box.w))) - x, h: up(Math.max(...boxes.map((box) => box.y + box.h))) - y };
}

/** The boxes that a band drawn between two corners touches. */
export function inBand(a: { x: number; y: number }, b: { x: number; y: number }, boxes: ReadonlyMap<string, Rect>): string[] {
  const [left, right, top, bottom] = [Math.min(a.x, b.x), Math.max(a.x, b.x), Math.min(a.y, b.y), Math.max(a.y, b.y)];
  return [...boxes].flatMap(([id, box]) => (box.x < right && box.x + box.w > left && box.y < bottom && box.y + box.h > top ? [id] : []));
}

/** Puts all boxes on the grid, from the top down. None goes up, so the order stays and nothing gets too close. */
export function allOnGrid(boxes: Map<string, Rect>): Map<string, Rect> {
  const done = new Map<string, Rect>();
  for (const [id, rect] of [...boxes].sort(([, a], [, b]) => a.y - b.y)) {
    const at = { ...rect, x: toGrid(rect.x), y: Math.ceil(rect.y / GRID) * GRID };
    while ([...done.values()].some((other) => touches(at, other))) at.y += GRID;
    done.set(id, at);
  }
  return done;
}
export function nearest(rect: Rect, others: Rect[]): Rect {
  const free = (at: Rect) => !others.some((item) => touches(at, item));
  if (free(rect)) return rect;
  const far = (item: Rect) => Math.hypot(item.x + item.w / 2 - rect.x - rect.w / 2, item.y + item.h / 2 - rect.y - rect.h / 2);
  const near = [...others].sort((a, b) => far(a) - far(b)).slice(0, 40);
  const xs = [rect.x, ...near.flatMap((item) => [item.x - rect.w - GAP, item.x + item.w + GAP])];
  const ys = [rect.y, ...near.flatMap((item) => [item.y - rect.h - GAP, item.y + item.h + GAP])];
  const away = (at: Rect) => Math.hypot(at.x - rect.x, at.y - rect.y);
  const spots = xs.flatMap((x) => ys.map((y) => ({ ...rect, x, y }))).sort((a, b) => away(a) - away(b));
  return spots.find(free) ?? clear(rect, others);
}

/**
 * Where the answer to a comment goes: right beside its pin when it may lie on what the pin is on, or else beside that box, at the
 * height of the pin. `others`: what it keeps clear of.
 */
export function besidePin(pin: { x: number; y: number }, size: { w: number; h: number }, on: Rect | undefined, others: Rect[]): Rect {
  return nearest({ ...size, x: on ? on.x + on.w + BESIDE : pin.x + 48, y: pin.y - 24 }, others);
}

/** A place for every box that has none: beside its parent, or below everything. Parents come before their branches. */
export function place(boxes: Box[]): Map<string, Rect> {
  const placed = new Map<string, Rect>();
  const ground = new Set(boxes.flatMap(({ id, z }) => (isBackground(z) ? [id] : [])));
  for (const { id, w, h, at } of boxes) if (at) placed.set(id, { ...at, w, h });
  for (const { id, parent, w, h, at } of boxes) {
    if (at) continue;
    const all = [...placed.values()];
    const from = parent ? placed.get(parent) : undefined;
    const spot = from
      ? { x: from.x + from.w + BESIDE, y: from.y }
      : all.length
        ? { x: Math.min(...all.map((item) => item.x)), y: Math.max(...all.map((item) => item.y + item.h)) + 60 }
        : { x: 0, y: 0 };
    placed.set(id, clear({ ...spot, w, h }, [...placed].flatMap(([one, rect]) => (ground.has(one) ? [] : [rect]))));
  }
  return placed;
}

/**
 * Pushes boxes down so none overlap. The higher ones keep their place, and before them `first`. `still`: what the user put
 * over or under others, or locked. These are not pushed and push nothing. `areas`: columns, which stay
 * and push what is no part of them.
 */
export function settle(wanted: Map<string, Rect>, first?: string, still: ReadonlySet<string> = new Set(), areas: readonly Rect[] = []): Map<string, Rect> {
  const order = [...wanted].sort(([a, p], [b, q]) => (a === first ? -1 : b === first ? 1 : p.y - q.y || p.x - q.x));
  const done = new Map<string, Rect>();
  const inTheWay: Rect[] = [...areas];
  for (const [id, rect] of order) {
    const at = still.has(id) ? rect : clear(rect, inTheWay);
    if (!still.has(id)) inTheWay.push(at);
    done.set(id, at);
  }
  return done;
}

/** How much wider than high the boxes lie together, as a screen is. */
const WIDE = 1.6;
/** Boxes beside another stand in one column until it is this high, or as high as that one. */
const HIGH = 2 * USUAL;
/** `to`: what a box was given to. */
export type Loose = Box & { to?: readonly string[] };
/** Boxes that keep their places among each other. All of them are on the grid, from 0, 0. */
type Block = { w: number; h: number; rects: Map<string, Rect> };
const onGrid = (size: number) => Math.ceil(size / GRID) * GRID;
/** From the top down, and from the left in a row. */
const byPlace = (a: { x: number; y: number }, b: { x: number; y: number }) => a.y - b.y || a.x - b.x;

/**
 * Puts boxes in order: what was given to a box stands left of it, and what came of it to the right. Such groups fill the shape of a screen,
 * and the boxes without any connection come after them. `ties`: lines that the user or an agent drew. They count for boxes that nothing else holds.
 * What is above or left of something else now stays so where it can, so that doing it again changes nothing.
 */
export function organize(boxes: readonly Loose[], ties: readonly (readonly [from: string, to: string])[] = []): Map<string, Rect> {
  const all = new Map(boxes.map((box) => [box.id, box]));
  const sorted = [...boxes].sort((a, b) => (a.at && b.at ? byPlace(a.at, b.at) : Number(!a.at) - Number(!b.at)));
  const parent = new Map(boxes.flatMap(({ id, parent }) => (parent !== undefined && parent !== id && all.has(parent) ? [[id, parent] as const] : [])));
  /** Whose left side a box stands on. */
  const host = new Map<string, string>();
  const isRoot = (id: string) => !parent.has(id) && !host.has(id);
  const holds = new Set(parent.values());
  for (const { id, to } of sorted) {
    const on = to?.find((one) => one !== id && all.has(one) && !host.has(one));
    if (on !== undefined && isRoot(id) && !holds.has(id)) host.set(id, on);
  }
  const under = (id: string, top: string) => { for (let at: string | undefined = id; at !== undefined; at = parent.get(at) ?? host.get(at)) if (at === top) return true; return false; };
  for (const [from, to] of ties) {
    if (!all.has(from) || !all.has(to)) continue;
    const hosts = new Set(host.values());
    if (isRoot(to) && !under(from, to)) {
      // What stands left of a box has nothing on its other side, so this goes there too.
      if (!host.has(from)) parent.set(to, from);
      else if (!hosts.has(to) && ![...parent.values()].includes(to)) host.set(to, host.get(from)!);
    } else if (isRoot(from) && !hosts.has(from) && ![...parent.values()].includes(from) && !under(to, from)) host.set(from, host.get(to) ?? to);
  }
  const listed = (of: ReadonlyMap<string, string>) => Map.groupBy(sorted.filter(({ id }) => of.has(id)), ({ id }) => of.get(id)!);
  const [left, right] = [listed(host), listed(parent)];

  /** In so many columns, each box in the one that is the shortest so far. `end`: they line up on their right sides. */
  const inColumns = (some: readonly Box[], count: number, end: boolean): Block => {
    const lists = Array.from({ length: count }, () => ({ w: 0, h: 0, boxes: [] as { box: Box; y: number }[] }));
    for (const box of some) {
      const list = lists.reduce((least, one) => (one.h < least.h ? one : least));
      list.boxes.push({ box, y: list.h });
      list.w = Math.max(list.w, onGrid(box.w + GAP));
      list.h += onGrid(box.h + GAP);
    }
    const rects = new Map<string, Rect>();
    let x = 0;
    for (const { w, boxes } of lists) {
      for (const { box, y } of boxes) rects.set(box.id, { x: end ? x + w - onGrid(box.w + GAP) : x, y, w: box.w, h: box.h });
      x += w;
    }
    return { w: x, h: Math.max(...lists.map((list) => list.h)), rects };
  };
  /** One column while that is not high. Otherwise as many as come nearest to the shape of a screen, together with the box they stand at. */
  const columns = (some: readonly Box[], at?: Box, end = false): Block => {
    let best = inColumns(some, 1, end);
    if (at && best.h <= Math.max(at.h, HIGH)) return best;
    const sizeOf = ({ w, h }: Block) => Math.max(w + (at ? at.w + BESIDE : 0), Math.max(h, at?.h ?? 0) * WIDE);
    for (let count = 2; count <= Math.min(some.length, 40); count++) {
      const next = inColumns(some, count, end);
      if (sizeOf(next) < sizeOf(best)) best = next;
    }
    return best;
  };
  const add = (to: Map<string, Rect>, { rects }: Block, x: number, y: number) => { for (const [id, rect] of rects) to.set(id, { ...rect, x: rect.x + x, y: rect.y + y }); };
  const apart = onGrid(BESIDE);
  const tree = (box: Box): Block => {
    const rects = new Map<string, Rect>();
    const given = left.has(box.id) ? columns(left.get(box.id)!, box, true) : undefined;
    if (given) add(rects, given, 0, 0);
    const x = given ? given.w + apart : 0;
    rects.set(box.id, { x, y: 0, w: box.w, h: box.h });
    const next = x + onGrid(box.w) + apart;
    let [y, w] = [0, x + onGrid(box.w)];
    const put = (block: Block) => { add(rects, block, next, y); y += block.h; w = Math.max(w, next + block.w); };
    let ends: Box[] = [];
    const flush = () => { if (ends.length) put(columns(ends, box)); ends = []; };
    for (const one of right.get(box.id) ?? []) {
      if (!right.has(one.id) && !left.has(one.id)) { ends.push(one); continue; }
      flush();
      const block = tree(one);
      put({ ...block, h: block.h + GRID });
    }
    flush();
    return { w, h: Math.max(onGrid(box.h + GAP), given?.h ?? 0, y), rects };
  };

  const alone = sorted.filter(({ id }) => isRoot(id) && !left.has(id) && !right.has(id));
  const blocks = sorted.filter(({ id }) => isRoot(id) && (left.has(id) || right.has(id))).map(tree);
  // By where the group is now, which is not always where its first box is.
  const cornerOf = ({ rects }: Block) => {
    const at = [...rects.keys()].flatMap((id) => all.get(id)!.at ?? []);
    return at.length ? { x: Math.min(...at.map((one) => one.x)), y: Math.min(...at.map((one) => one.y)) } : { x: Infinity, y: Infinity };
  };
  const corners = new Map(blocks.map((block) => [block, cornerOf(block)]));
  blocks.sort((a, b) => { const [p, q] = [corners.get(a)!, corners.get(b)!]; return p.y === q.y && p.x === q.x ? 0 : byPlace(p, q) || 0; });
  if (alone.length) blocks.push(columns(alone));

  const between = onGrid(60);
  /** Rows from the left that are at most this wide. */
  const rows = (most: number) => {
    const spots: { x: number; y: number }[] = [];
    let [x, y, high, wide] = [0, 0, 0, 0];
    for (const block of blocks) {
      if (x && x + block.w > most) [x, y, high] = [0, y + high + between, 0];
      spots.push({ x, y });
      wide = Math.max(wide, x + block.w);
      high = Math.max(high, block.h);
      x += block.w + between;
    }
    return { spots, size: Math.max(wide, (y + high) * WIDE) };
  };
  // The width with which all of them can be seen from the nearest.
  let best = rows(Infinity);
  for (let from = 0; from < blocks.length; from++) {
    let most = -between;
    for (const block of blocks.slice(from, from + 40)) {
      most += block.w + between;
      const next = rows(most);
      if (next.size < best.size) best = next;
    }
  }
  const done = new Map<string, Rect>();
  blocks.forEach((block, i) => add(done, block, best.spots[i]!.x, best.spots[i]!.y));
  return done;
}

/** Boxes of a group beside and below each other, in their order and about as wide as a screen, with the frame around them. From 0, 0. */
export function grouped(boxes: readonly { id: string; w: number; h: number }[]): { area: Rect; rects: Map<string, Rect> } {
  if (!boxes.length) return { area: { x: 0, y: 0, ...COLUMN }, rects: new Map() };
  const rects = organize(boxes.map(({ id, w, h }) => ({ id, w, h })));
  const { x, y, w, h } = around([...rects.values()]);
  return { area: { x: 0, y: 0, w, h }, rects: new Map([...rects].map(([id, rect]) => [id, { ...rect, x: rect.x - x, y: rect.y - y }])) };
}
/** Between groups, where their lines and titles go. */
const ROOM = GRID * 3;
/**
 * New corners for things that got another size, or that lie too far apart. What was left of, right of, above or below another stays so,
 * and what began at the same line still does. `close`: takes out the empty room between them. Otherwise they only make way.
 */
export function apart(blocks: readonly { id: string; was: Rect; w: number; h: number }[], close: boolean): Map<string, { x: number; y: number }> {
  const gapOf = (a: Rect, b: Rect, side: Side) => Math.max(b[side] - a[side] - a[sizeOf[side]], a[side] - b[side] - b[sizeOf[side]]);
  const done = new Map(blocks.map(({ id, was }) => [id, { x: was.x, y: was.y }]));
  for (const side of ["x", "y"] as const) {
    const order = [...blocks].sort((a, b) => a.was[side] - b.was[side]);
    let [from, start, at] = [-Infinity, 0, order[0]?.was[side] ?? 0];
    for (let i = 0; i < order.length; ) {
      from = order[i]!.was[side];
      const line = order.slice(i).filter((one) => one.was[side] - from < GRID * 2);
      const next = i ? at + (close ? Math.min(from - start, GRID * 2) : from - start) : from;
      /** Past everything before it that it has to stay clear of on this side. */
      const past = (one: (typeof blocks)[number], others: typeof blocks) => Math.max(-Infinity, ...others.flatMap((other) => {
        const [gap, across] = [gapOf(other.was, one.was, side), gapOf(other.was, one.was, side === "x" ? "y" : "x")];
        if (gap < across || (gap === across && side === "y")) return [];
        return [onGrid(done.get(other.id)![side] + other[side === "x" ? "w" : "h"] + (close ? ROOM : Math.min(ROOM, Math.max(LEAST, gap))))];
      }));
      const before = order.slice(0, i);
      at = Math.max(next, ...line.map((one) => past(one, before)));
      line.forEach((one, j) => { done.get(one.id)![side] = Math.max(at, past(one, line.slice(0, j))); });
      [start, i] = [from, i + line.length];
    }
  }
  return done;
}

const EDGE = 16;
type Point = [x: number, y: number];
/** A line through these points, with round corners. */
function through(points: Point[], radius: number): string {
  // Without the points that change nothing.
  const at = points.filter(([x, y], i) => {
    const [before, after] = [points[i - 1], points[i + 1]];
    return !before || !after || !((before[0] === x && x === after[0]) || (before[1] === y && y === after[1]));
  });
  let path = `M${at[0]![0]} ${at[0]![1]}`;
  for (let i = 1; i < at.length - 1; i++) {
    const [[ax, ay], [x, y], [bx, by]] = [at[i - 1]!, at[i]!, at[i + 1]!];
    const [before, after] = [Math.hypot(x - ax, y - ay), Math.hypot(bx - x, by - y)];
    const r = Math.min(radius, before / 2, after / 2);
    if (r < 1) path += `L${x} ${y}`;
    else path += `L${x - ((x - ax) / before) * r} ${y - ((y - ay) / before) * r}Q${x} ${y} ${x + ((bx - x) / after) * r} ${y + ((by - y) / after) * r}`;
  }
  return `${path}L${at.at(-1)![0]} ${at.at(-1)![1]}`;
}

/** A loose line from the side of one box to the side of another. */
export function wire(x1: number, y1: number, x2: number, y2: number, radius = 14): string {
  const middle = (x1 + x2) / 2;
  return through([[x1, y1], [middle, y1], [middle, y2], [x2, y2]], radius);
}

/** The height of a label on a line. */
const LABEL = 20;
const APART = 10;
/** How far a line goes out before it turns along its box. */
const OUT = 24;
type Part = { x: number; y: number; X: number; Y: number };
const partsOf = (points: Point[]): Part[] => points.slice(1).map(([x, y], i) => ({ x: Math.min(points[i]![0], x), y: Math.min(points[i]![1], y), X: Math.max(points[i]![0], x), Y: Math.max(points[i]![1], y) }));
const lengthOf = ({ x, y, X, Y }: Part) => X - x + Y - y;
const isFlat = (one: Part) => one.y === one.Y;
/** `near`: how far outside the box counts too. */
const isUnder = (one: Part, box: Rect, near = -2) => one.X > box.x - near && one.x < box.x + box.w + near && one.Y > box.y - near && one.y < box.y + box.h + near;
/** What is left to see of a part that runs behind these boxes. */
const seen = (part: Part, boxes: Rect[]) => boxes.reduce<Part[]>((left, box) => left.flatMap((one) => {
  if (!isUnder(one, box)) return [one];
  const ends = isFlat(one) ? [{ ...one, X: box.x }, { ...one, x: box.x + box.w }] : [{ ...one, Y: box.y }, { ...one, y: box.y + box.h }];
  return ends.filter(({ x, y, X, Y }) => x <= X && y <= Y);
}), [part]);
/** Whether two parts lie on each other, or too close beside each other to tell them apart. */
const together = (a: Part, b: Part) => {
  if (!lengthOf(a) || !lengthOf(b) || isFlat(a) !== isFlat(b)) return false;
  return isFlat(a) ? Math.abs(a.y - b.y) < APART && a.x < b.X && b.x < a.X : Math.abs(a.x - b.x) < APART && a.y < b.Y && b.y < a.Y;
};
/** Only nearby segments can cross or run together. */
const nearPart = (a: Part, b: Part) => a.x < b.X + APART && b.x < a.X + APART && a.y < b.Y + APART && b.y < a.Y + APART;
const cross = (a: Part, b: Part) => a.x < b.X && b.x < a.X && a.y < b.Y && b.y < a.Y;

type End = { box: Rect; offset: number; order: number; distance: number; rank: number };
const middle = (start: number, size: number, offset: number) => start + size / 2 + Math.sign(offset) * Math.min(Math.abs(offset), Math.max(0, size / 2 - EDGE));

/** Try both orientations of the same shapes. In this one the first segment is horizontal.
 * A passage fixes that segment to a particular row. */
function waysOf(a: Rect, b: Rect, y: number | undefined, start: number, end: number, rank: number, weigh: (points: Point[], detour?: boolean) => void, shift: number, wall?: Rect, corner?: "near" | "far") {
  const y1 = y ?? middle(a.y, a.h, start), y2 = middle(b.y, b.h, end);
  const outBy = OUT + shift;
  const right = a.x + a.w, far = b.x + b.w;
  const dir = b.x + b.w / 2 >= a.x + a.w / 2 ? 1 : -1;
  const x1 = dir > 0 ? right : a.x, x2 = dir > 0 ? b.x : far;
  const gap = (x2 - x1) * dir;
  if (wall) {
    // A lane just beyond the obstruction, with room for a rounded turn at each end.
    if (gap <= 0) return;
    // A neighbouring box may block the run from the middle to the lane.
    const side = corner === "near" ? dir : -dir;
    const from = middle(a.x, a.w, corner ? side * a.w : start);
    const to = middle(b.x, b.w, corner ? -side * b.w : end);
    for (const lane of [wall.y - outBy, wall.y + wall.h + outBy]) {
      const first = x1 + dir * Math.min(outBy, gap / 3);
      const last = x2 - dir * Math.min(outBy, gap / 3);
      const before: Point[] = y === undefined && lane >= a.y + EDGE && lane <= a.y + a.h - EDGE ? [[x1, lane]]
        : y === undefined && (lane < a.y || lane > a.y + a.h)
        ? [[from, lane < a.y ? a.y : a.y + a.h], [from, lane]]
        : [[x1, y1], [first, y1], [first, lane]];
      const after: Point[] = lane >= b.y + EDGE && lane <= b.y + b.h - EDGE ? [[x2, lane]]
        : lane < b.y || lane > b.y + b.h
        ? [[to, lane], [to, lane < b.y ? b.y : b.y + b.h]]
        : [[last, lane], [last, y2], [x2, y2]];
      weigh([...before, ...after]);
    }
    return;
  }
  if (gap > 0) {
    const low = Math.max(a.y, b.y) + EDGE, high = Math.min(a.y + a.h, b.y + b.h) - EDGE;
    const at = y ?? Math.max(low, Math.min(high, y1));
    if (y1 === y2) weigh([[x1, y1], [x2, y1]]);
    else if (at >= low && at <= high) {
      weigh([[x1, at], [x2, at]]);
      if (y === undefined && (at === low || at === high)) weigh([[x1, (low + high) / 2], [x2, (low + high) / 2]]);
    }
    if (y1 !== y2) {
      // Aim diagonals towards their destination, leaving the middle free for straight lines.
      const inset = EDGE + rank * APART + Math.abs(shift);
      const from = y === undefined && low > high ? a.y + a.h / 2 + Math.sign(y2 - y1) * Math.max(0, a.h / 2 - inset) : y1;
      // Even a narrow gap can hold a second turn beside the centre.
      const near = Math.min(outBy + rank * EDGE, gap / 2, Math.max(LEAST, gap / 2 - Math.abs(shift)));
      // When the centre is busy, the end nearer the outside edge can open a clear lane.
      if (shift && low > high && b.h > EDGE * 2) {
        const to = y2 < y1 ? b.y + EDGE : b.y + b.h - EDGE;
        const turn = x1 + dir * near;
        weigh([[x1, from], [turn, from], [turn, to], [x2, to]]);
      }
      for (const turn of [x1 + dir * near, x2 - dir * near, (x1 + x2) / 2]) {
        weigh([[x1, from], [turn, from], [turn, y2], [x2, y2]]);
      }
    }
  }
  const x = middle(b.x, b.w, end);
  if ((x - x1) * dir >= EDGE && (y1 < b.y || y1 > b.y + b.h)) {
    const edge = y1 < b.y ? b.y : b.y + b.h;
    weigh([[x1, y1], [x, y1], [x, edge]]);
    if (y === undefined && gap > Math.abs(y1 - edge)) {
      const along = middle(a.y, a.h, Math.sign(edge - y1) * a.h / 4);
      const across = middle(b.x, b.w, -dir * b.w / 4);
      weigh([[x1, along], [across, along], [across, edge]]);
    }
    // Between two rows and two columns, stay in the gaps.
    if (gap > outBy && Math.abs(y1 - edge) > outBy) {
      const first = x1 + dir * outBy, last = edge + Math.sign(y1 - edge) * outBy;
      weigh([[x1, y1], [first, y1], [first, last], [x, last], [x, edge]]);
    }
  }
  if (y1 === y2 || (gap > 0 && shift !== 0)) return;
  // Around the same side of both boxes, nest the turns instead of crossing at one end.
  const from = y1 < y2 && y === undefined ? middle(a.y, a.h, -start) : y1;
  const to = y1 > y2 ? middle(b.y, b.h, -end) : y2;
  for (const side of [-1, 1]) {
    const out = side > 0 ? Math.max(right, far) + outBy : Math.min(a.x, b.x) - outBy;
    weigh([[side > 0 ? right : a.x, from], [out, from], [out, to], [side > 0 ? far : b.x, to]], gap > 0);
  }
}

/** Look only in the row or column of each segment. Most of the map is far away. */
function bands<T>(size: number) {
  const rows = new Map<number, T[]>(), columns = new Map<number, T[]>();
  const add = (map: Map<number, T[]>, low: number, high: number, item: T) => {
    for (let i = Math.floor((low - APART) / size); i <= Math.floor((high + APART) / size); i++) {
      if (!map.has(i)) map.set(i, []);
      map.get(i)!.push(item);
    }
  };
  return {
    put(item: T, { x, y, X, Y }: Part) {
      add(rows, y, Y, item);
      add(columns, x, X, item);
    },
    near(part: Part) {
      return (isFlat(part) ? rows.get(Math.floor(part.y / size)) : columns.get(Math.floor(part.x / size))) ?? [];
    },
  };
}

/** Boxes that stand in the way of a label. */
const isFree = (at: { x: number; y: number }, wide: number, boxes: Iterable<Rect>) => {
  const label = { x: at.x - wide / 2, X: at.x + wide / 2, y: at.y - LABEL / 2, Y: at.y + LABEL / 2 };
  for (const box of boxes) if (isUnder(label, box, 2)) return false;
  return true;
};
type Arc = { path: string; x: number; y: number; mid: { x: number; y: number } };
/**
 * Lines that somebody drew: a curve straight from one box to the other, behind what lies between. A way around many boxes is long,
 * and hides which two belong together. Those that end on the same side of a box spread along it.
 */
function arcs(lines: readonly { from: string; to: string; drawn?: boolean; wide?: number }[], rects: ReadonlyMap<string, Rect>, areas: ReadonlyMap<string, Rect>): (Arc | undefined)[] {
  type Tip = { box: Rect; side: Side; out: 1 | -1; order: number; at: number };
  const sides = new Map<string, Tip[]>();
  const pairs = lines.map(({ from, to, drawn }): [Tip, Tip] | undefined => {
    const [a, b] = [rects.get(from) ?? areas.get(from), rects.get(to) ?? areas.get(to)];
    if (!drawn || !a || !b) return undefined;
    const [dx, dy] = [b.x + b.w / 2 - a.x - a.w / 2, b.y + b.h / 2 - a.y - a.h / 2];
    const side = Math.abs(dx) - (a.w + b.w) / 2 >= Math.abs(dy) - (a.h + b.h) / 2 ? "x" : "y";
    const forth = (side === "x" ? dx : dy) >= 0 ? 1 : -1;
    const tip = (id: string, box: Rect, out: 1 | -1, order: number): Tip => {
      const one = { box, side, out, order, at: 0 } as Tip;
      const key = `${id} ${side} ${out}`;
      sides.set(key, [...(sides.get(key) ?? []), one]);
      return one;
    };
    const across = side === "x" ? dy : dx;
    return [tip(from, a, forth, across), tip(to, b, -forth as 1 | -1, -across)];
  });
  for (const tips of sides.values()) {
    tips.sort((a, b) => a.order - b.order);
    tips.forEach((tip, i) => {
      const [start, size] = tip.side === "x" ? [tip.box.y, tip.box.h] : [tip.box.x, tip.box.w];
      tip.at = middle(start, size, (i - (tips.length - 1) / 2) * Math.min(EDGE * 1.5, Math.max(0, size - EDGE * 2) / tips.length));
    });
  }
  const pointOf = ({ box, side, out, at }: Tip): Point => (side === "x" ? [out > 0 ? box.x + box.w : box.x, at] : [at, out > 0 ? box.y + box.h : box.y]);
  return pairs.map((pair, i) => {
    if (!pair) return undefined;
    const [p, q] = pair.map(pointOf) as [Point, Point];
    const { side, out } = pair[0];
    // Nearly level ones are straight, and the longer the way, the wider the bend.
    const bend = Math.min(220, Math.max(24, Math.abs(side === "x" ? q[0] - p[0] : q[1] - p[1]) * 0.45)) * out;
    const [c, d]: [Point, Point] = side === "x" ? [[p[0] + bend, p[1]], [q[0] - bend, q[1]]] : [[p[0], p[1] + bend], [q[0], q[1] - bend]];
    const on = (t: number) => {
      const v = (at: 0 | 1) => (1 - t) ** 3 * p[at] + 3 * (1 - t) ** 2 * t * c[at] + 3 * (1 - t) * t ** 2 * d[at] + t ** 3 * q[at];
      return { x: v(0), y: v(1) };
    };
    const wide = lines[i]!.wide ?? 0;
    // The label stands in the middle, or as near to it as no box covers it.
    const spots = Array.from({ length: 33 }, (_, n) => 0.5 + (n % 2 ? 1 : -1) * Math.ceil(n / 2) * 0.025);
    return { path: `M${p[0]} ${p[1]}C${c[0]} ${c[1]} ${d[0]} ${d[1]} ${q[0]} ${q[1]}`, x: p[0], y: p[1], mid: (wide ? spots.map(on).find((at) => isFree(at, wide, rects.values())) : undefined) ?? on(0.5) };
  });
}

const flipped = ({ x, y, w, h }: Rect): Rect => ({ x: y, y: x, w: h, h: w });

/** Frames can be ends, but do not obstruct lines to their contents. Row offsets stay fixed. `drawn`: by somebody, see `arcs`. `wide`: the width of its label. */
export function route(lines: { from: string; to: string; y?: number; drawn?: boolean; wide?: number }[], rects: ReadonlyMap<string, Rect>, areas: ReadonlyMap<string, Rect> = new Map(), radius = 14): ({ path: string; x: number; y: number; mid: { x: number; y: number } } | undefined)[] {
  const drawn = arcs(lines, rects, areas);
  // Bound the number of bands even for very widely scattered boxes.
  let size = 256;
  for (const { x, y, w, h } of [...rects.values(), ...areas.values()]) size = Math.max(size, Math.abs(x) / 64, Math.abs(y) / 64, w / 64, h / 64);
  const boxes = bands<Rect>(size);
  for (const box of rects.values()) boxes.put(box, { x: box.x, y: box.y, X: box.x + box.w, Y: box.y + box.h });
  // Order the ports on each side by the position of the opposite box. Only neighbours
  // participate, so dragging a distant box cannot change the spacing.
  const sides = new Map<string, End[]>();
  const corners = new Map<string, End[]>();
  const port = (id: string, box: Rect, other: Rect, row: boolean) => {
    const dx = other.x + other.w / 2 - box.x - box.w / 2, dy = other.y + other.h / 2 - box.y - box.h / 2;
    const across = row || Math.abs(dx) - (box.w + other.w) / 2 >= Math.abs(dy) - (box.h + other.h) / 2;
    const key = id + (across ? dx > 0 ? "R" : "L" : dy > 0 ? "B" : "T");
    const end = { box, offset: 0, order: across ? dy : dx, distance: Math.abs(dx) + Math.abs(dy), rank: 0 };
    if (!sides.has(key)) sides.set(key, []);
    sides.get(key)!.push(end);
    return end;
  };
  // Fan out from the busier box, even for incoming lines. Restore the arrow
  // direction after routing. A line from a particular row always starts there.
  const degree = new Map<string, number>();
  for (const { from, to, drawn } of lines) {
    if (drawn) continue;
    degree.set(from, (degree.get(from) ?? 0) + 1);
    degree.set(to, (degree.get(to) ?? 0) + 1);
  }
  const pairs = lines.map(({ from, to, y, drawn }) => {
    if (drawn) return;
    const reverse = y === undefined && degree.get(from)! < degree.get(to)!;
    if (reverse) [from, to] = [to, from];
    const a = rects.get(from) ?? areas.get(from), b = rects.get(to) ?? areas.get(to);
    if (!a || !b) return;
    const start = port(from, a, b, y !== undefined);
    // Diagonals can leave either side of their corner. Reserve the outermost
    // slot for the furthest destination, even when the other side wins.
    if (y === undefined && (a.x + a.w < b.x || b.x + b.w < a.x) && (a.y + a.h < b.y || b.y + b.h < a.y)) {
      const key = from + (a.x < b.x ? "R" : "L") + (a.y < b.y ? "B" : "T");
      if (!corners.has(key)) corners.set(key, []);
      corners.get(key)!.push(start);
    }
    return { start, end: port(to, b, a, false), reverse };
  });
  for (const ends of sides.values()) {
    ends.sort((a, b) => a.order - b.order);
    ends.forEach((end, i) => end.offset = (i - (ends.length - 1) / 2) * EDGE);
  }

  for (const ends of corners.values()) {
    ends.sort((a, b) => b.distance - a.distance);
    ends.forEach((end, i) => end.rank = i);
  }
  const placed = bands<Part>(size);
  // Lines from the rows of one box take their lanes in such an order that they need not cross:
  // the ones that go up from the top, then the ones that go down from the bottom.
  const rows = new Map<string, number[]>();
  lines.forEach(({ from, y }, i) => { if (y !== undefined && pairs[i]) rows.set(from, [...(rows.get(from) ?? []), i]); });
  const turns = lines.map((_, i) => i);
  for (const slots of rows.values()) {
    const up = (i: number) => pairs[i]!.end.box.y + pairs[i]!.end.box.h / 2 < pairs[i]!.start.box.y + lines[i]!.y!;
    const sorted = [...slots].sort((a, b) => Number(up(b)) - Number(up(a)) || (up(a) ? lines[a]!.y! - lines[b]!.y! : lines[b]!.y! - lines[a]!.y!));
    slots.forEach((slot, n) => turns[slot] = sorted[n]!);
  }
  const all: ({ points: Point[]; parts: Part[] } | undefined)[] = [];
  for (const i of turns) all[i] = lay(i);
  function lay(i: number) {
    const pair = pairs[i];
    if (!pair) return;
    const { box: a, offset: start, rank } = pair.start;
    const { box: b, offset: end } = pair.end;
    const line = lines[i]!;
    let directWall: Rect | undefined;
    let best: { points: Point[]; parts: Part[]; cost: number; wall?: Rect; retry: boolean } | undefined;
    const weigh = (points: Point[], detour = false) => {
      // A far-side exit is a last resort when the facing sides are blocked.
      let cost = (points.length - 2) * 36 + (detour ? 850 : 0);
      for (let i = 1; i < points.length; i++) cost += Math.abs(points[i]![0] - points[i - 1]![0]) + Math.abs(points[i]![1] - points[i - 1]![1]);
      if (best && cost >= best.cost) return;
      const parts = partsOf(points);
      let wall: Rect | undefined, shared = false;
      for (const one of parts) {
        if (isUnder(one, a) || isUnder(one, b)) cost += 10000;
        for (const box of boxes.near(one)) {
          if (box === a || box === b || !isUnder(one, box, 5)) continue;
          if (box !== wall) cost += 1250;
          wall = box;
          if (parts.length === 1) directWall = box;
        }
        if (best && cost >= best.cost) return;
        for (const part of placed.near(one)) {
          if (!nearPart(one, part)) continue;
          if (together(one, part)) { cost += 500; shared = true; }
          else if (cross(one, part)) cost += 44;
          if (best && cost >= best.cost) return;
        }
      }
      // A few pixels saved do not justify switching sides.
      if (!best || cost + 10 < best.cost) best = { points, parts, cost, wall, retry: shared || detour || !!wall };
    };
    const tryWays = (shift: number, wall?: Rect, corner?: "near" | "far") => {
      waysOf(a, b, line.y === undefined ? undefined : a.y + line.y, start + shift, end + shift, rank, weigh, shift, wall, corner);
      if (line.y === undefined) waysOf(flipped(a), flipped(b), undefined, start + shift, end + shift, rank, (points, detour) => weigh(points.map(([y, x]) => [x, y]), detour), shift, wall && flipped(wall), corner);
    };
    tryWays(0);
    const wall = best?.wall ?? directWall;
    if (wall) tryWays(0, wall);
    if (best?.retry) for (const shift of [-APART, APART, 2 * APART, 3 * APART, 4 * APART, 5 * APART]) {
      tryWays(shift);
      if (wall) tryWays(shift, wall);
      // Try the corners once, including around a second box blocking the detour.
      if (wall && best?.wall && shift === -APART) {
        tryWays(shift, wall, "near");
        if (best.wall) tryWays(shift, wall, "far");
        if (best.wall && best.wall !== wall) tryWays(shift, best.wall, "far");
      }
      if (!best?.retry) break;
    }
    if (best && pair.reverse) best.points.reverse();
    if (best) for (const part of best.parts) placed.put(part, part);
    return best;
  }
  return all.map((one, index) => {
    if (!one) return drawn[index];
    // The middle of its longest part that is its own and in sight, where something can be put on it.
    const open = one.parts.flatMap((part) => seen(part, boxes.near(part).filter((box) => isUnder(part, box))));
    const own = open.filter((part) => !placed.near(part).some((other) => part !== other && nearPart(part, other) && together(part, other)));
    const { x, y, X, Y } = (own.some((part) => lengthOf(part) > 20) ? own : open.length ? open : one.parts).reduce((long, part) => (lengthOf(part) > lengthOf(long) ? part : long));
    return { path: through(one.points, radius), x: one.points[0]![0], y: one.points[0]![1], mid: { x: (x + X) / 2, y: (y + Y) / 2 } };
  });
}
