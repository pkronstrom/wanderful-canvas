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
/** The size of the squares that boxes line up with. */
export const GRID = 24;
export const toGrid = (at: number) => Math.round(at / GRID) * GRID;
/** The closest corner of the grid where a box is not in the way of another. Where it is, when there is none close by. */
export function snapped(rect: Rect, others: Rect[]): Rect {
  const steps = [0, 1, -1, 2, -2].map((step) => step * GRID);
  const spots = steps.flatMap((dx) => steps.map((dy) => ({ ...rect, x: toGrid(rect.x) + dx, y: toGrid(rect.y) + dy })));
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

/** A tidy tree: branches to the right, in order, with no lines crossing. */
export function organize(boxes: Box[]): Map<string, Rect> {
  const done = new Map<string, Rect>();
  const put = (box: Box, x: number, y: number): number => {
    done.set(box.id, { x, y, w: box.w, h: box.h });
    let below = y;
    for (const branch of boxes.filter((item) => item.parent === box.id)) below = put(branch, x + box.w + BESIDE, below) + GAP + 6;
    return Math.max(y + box.h, below - GAP - 6);
  };
  let y = 0;
  for (const box of boxes) if (!box.parent || !boxes.some((item) => item.id === box.parent)) y = put(box, 0, y) + 60;
  return done;
}

/** Puts what is attached to a box left of it, and the rest below everything. `tidied` gets their places too. */
export function beside(items: (Box & { to?: string })[], tidied: Map<string, Rect>): void {
  for (const { id, to, w, h } of [...items.filter((item) => item.to), ...items.filter((item) => !item.to)]) {
    const all = [...tidied.values()];
    const target = to === undefined ? undefined : tidied.get(to);
    const spot = target
      ? { x: target.x - w - BESIDE, y: target.y }
      : { x: 0, y: all.length ? Math.max(...all.map((rect) => rect.y + rect.h)) + 60 : 0 };
    tidied.set(id, clear({ ...spot, w, h }, all));
  }
}

const EDGE = 16;
type Point = [x: number, y: number];
/** A line through these points, with small round corners. */
function through(points: Point[]): string {
  // Without the points that change nothing.
  const at = points.filter(([x, y], i) => {
    const [before, after] = [points[i - 1], points[i + 1]];
    return !before || !after || !((before[0] === x && x === after[0]) || (before[1] === y && y === after[1]));
  });
  let path = `M${at[0]![0]} ${at[0]![1]}`;
  for (let i = 1; i < at.length - 1; i++) {
    const [[ax, ay], [x, y], [bx, by]] = [at[i - 1]!, at[i]!, at[i + 1]!];
    const [before, after] = [Math.hypot(x - ax, y - ay), Math.hypot(bx - x, by - y)];
    const r = Math.min(5, before / 2, after / 2);
    if (r < 1) path += `L${x} ${y}`;
    else path += `L${x - ((x - ax) / before) * r} ${y - ((y - ay) / before) * r}Q${x} ${y} ${x + ((bx - x) / after) * r} ${y + ((by - y) / after) * r}`;
  }
  return `${path}L${at.at(-1)![0]} ${at.at(-1)![1]}`;
}

/** A line with square corners from the side of one box to the side of another. */
export function wire(x1: number, y1: number, x2: number, y2: number): string {
  const middle = (x1 + x2) / 2;
  return through([[x1, y1], [middle, y1], [middle, y2], [x2, y2]]);
}

const APART = 7;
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
  return isFlat(a) ? Math.abs(a.y - b.y) < APART - 1 && a.x < b.X && b.x < a.X : Math.abs(a.x - b.x) < APART - 1 && a.y < b.Y && b.y < a.Y;
};
const same = (a: Part, b: Part) => (isFlat(a) ? a.y === b.y : a.x === b.x);
const cross = (a: Part, b: Part) => isFlat(a) !== isFlat(b) && a.x < b.X && b.x < a.X && a.y < b.Y && b.y < a.Y;

/** The simple ways from one box to another. `y`: how far down in `a` it starts, when that is not the middle. */
function* waysOf(a: Rect, b: Rect, y: number | undefined, hub: boolean): Generator<Point[]> {
  const [left, right] = [Math.max(a.x, b.x) + EDGE, Math.min(a.x + a.w, b.x + b.w) - EDGE];
  const below = b.y >= a.y + a.h;
  if (y === undefined && left < right && (below || b.y + b.h <= a.y)) {
    const x = Math.max(left, Math.min(right, a.x + a.w / 2));
    yield below ? [[x, a.y + a.h], [x, b.y]] : [[x, a.y], [x, b.y + b.h]];
  }
  const y1 = a.y + (y ?? a.h / 2);
  const middle = b.y + b.h / 2;
  const edge = b.y + b.h / 2 > y1 ? b.y : b.y + b.h;
  for (const dir of [1, -1]) {
    const x1 = dir > 0 ? a.x + a.w : a.x;
    const x2 = dir > 0 ? b.x : b.x + b.w;
    const gap = (x2 - x1) * dir;
    if (gap > 0) {
      if (y1 >= b.y + Math.min(EDGE, b.h / 2) && y1 <= b.y + b.h - Math.min(EDGE, b.h / 2)) yield [[x1, y1], [x2, y1]];
      // Near the box that has more lines, so that they part or meet as one.
      const near = Math.min(OUT, gap / 2);
      for (const n of [0, 1, -1, 2, -2]) {
        const turn = (hub ? x1 + dir * near : x2 - dir * near) + n * APART;
        if ((turn - x1) * dir > 4 && (x2 - turn) * dir > 4) yield [[x1, y1], [turn, y1], [turn, middle], [x2, middle]];
      }
    }
    // Straight into its upper or lower edge.
    const x = Math.max(b.x + EDGE, Math.min(b.x + b.w - EDGE, dir > 0 ? Math.max(x1 + OUT, b.x + b.w / 2) : Math.min(x1 - OUT, b.x + b.w / 2)));
    if ((x - x1) * dir >= OUT / 2) yield [[x1, y1], [x, y1], [x, edge]];
    for (const n of [0, 1, 2]) {
      // Round one side of both.
      const out = dir > 0 ? Math.max(x1, b.x + b.w) + OUT + n * APART : Math.min(x1, b.x) - OUT - n * APART;
      yield [[x1, y1], [out, y1], [out, middle], [dir > 0 ? b.x + b.w : b.x, middle]];
    }
  }
}

/**
 * All lines of the map, planned together. The lines of a box leave from the middle of its edge and part like the branches of a
 * tree, and those to one box meet the same way. Others do not lie on each other. They may pass behind the boxes in between: a short line is calmer than a long way round. `y` is
 * how far down in its first box a line has to start, when it is about a passage there. `areas`: frames that a line can end at. Lines to boxes in them pass freely.
 * `drawn`: it says how two boxes relate, so it goes round others if it can, and never looks like a part of a line that is not drawn.
 */
export function route(lines: { from: string; to: string; y?: number; drawn?: boolean }[], rects: ReadonlyMap<string, Rect>, areas: ReadonlyMap<string, Rect> = new Map()): ({ path: string; x: number; y: number; mid: { x: number; y: number } } | undefined)[] {
  const boxes = [...rects.values()];
  const count = (key: "from" | "to", id: string) => lines.filter((one) => one[key] === id).length;
  const placed: { from: string; to: string; drawn: boolean; parts: Part[] }[] = [];
  const all = lines.map((line) => {
    const [a, b] = [rects.get(line.from) ?? areas.get(line.from), rects.get(line.to) ?? areas.get(line.to)];
    if (!a || !b) return undefined;
    const inWay = [...boxes, ...[a, b].filter((one) => !boxes.includes(one))];
    const from = `${line.from} ${line.y ?? ""}`;
    let best: { points: Point[]; parts: Part[]; cost: number } | undefined;
    const hub = count("from", line.from) >= count("to", line.to);
    const weigh = (points: Point[]) => {
      let cost = points.length * 30;
      for (let i = 1; i < points.length; i++) cost += Math.abs(points[i]![0] - points[i - 1]![0]) + Math.abs(points[i]![1] - points[i - 1]![1]);
      if (best && cost >= best.cost) return;
      const parts = partsOf(points);
      // Never through its own two boxes, and behind others only when that saves a good deal.
      // Nor right along the edge of another, where it looks like a part of it.
      for (const box of inWay) if (parts.some((one) => isUnder(one, box, box === a || box === b ? -2 : 5))) cost += box === a || box === b ? 5000 : line.drawn ? 1500 : 200;
      if (best && cost >= best.cost) return;
      for (const other of placed) {
        const kin = other.drawn === !!line.drawn && (other.from === from || other.to === line.to);
        for (const one of parts) for (const part of other.parts) {
          if (together(one, part)) {
            if (kin && same(one, part)) cost -= Math.min(20, lengthOf(one) / 10);
            else cost += 400;
          }
          else if (cross(one, part)) cost += 60;
        }
      }
      if (!best || cost < best.cost) best = { points, parts, cost };
    };
    for (const points of waysOf(a, b, line.y, hub)) weigh(points);
    if (!best) return undefined;
    placed.push({ from, to: line.to, drawn: !!line.drawn, parts: best.parts });
    return best;
  });
  return all.map((one) => {
    if (!one) return undefined;
    // The middle of its longest part that is its own and in sight, where something can be put on it.
    const open = one.parts.flatMap((part) => seen(part, boxes));
    const own = open.filter((part) => !placed.some(({ parts }) => parts !== one.parts && parts.some((other) => together(part, other))));
    const { x, y, X, Y } = (own.some((part) => lengthOf(part) > 20) ? own : open.length ? open : one.parts).reduce((long, part) => (lengthOf(part) > lengthOf(long) ? part : long));
    return { path: through(one.points), x: one.points[0]![0], y: one.points[0]![1], mid: { x: (x + X) / 2, y: (y + Y) / 2 } };
  });
}
