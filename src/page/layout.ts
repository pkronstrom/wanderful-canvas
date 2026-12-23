/** Where things go on the map. Plain arithmetic: no page, no conversations. */
export type Rect = { x: number; y: number; w: number; h: number };
export type Box = { id: string; parent?: string; w: number; h: number; at?: { x: number; y: number } };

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
  let free = -Infinity;
  for (const [id, box] of along(boxes, other)) {
    const at = { ...box, [edge]: to, [other]: box[other] < free ? Math.ceil(free / GRID) * GRID : box[other] };
    done.set(id, at);
    free = at[other] + at[sizeOf[other]] + LEAST;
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

/** A place for every box that has none: beside its parent, or below everything. Parents come before their branches. */
export function place(boxes: Box[]): Map<string, Rect> {
  const placed = new Map<string, Rect>();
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
    placed.set(id, clear({ ...spot, w, h }, all));
  }
  return placed;
}

/** Pushes boxes down so none overlap. The higher ones keep their place, and before them `first`. */
export function settle(wanted: Map<string, Rect>, first?: string): Map<string, Rect> {
  const order = [...wanted].sort(([a, p], [b, q]) => (a === first ? -1 : b === first ? 1 : p.y - q.y || p.x - q.x));
  const done = new Map<string, Rect>();
  for (const [id, rect] of order) done.set(id, clear(rect, [...done.values()]));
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
/**
 * Where a line leaves box `a` and enters box `b`, as short as it can be. `y` is how far down in `a` it has to start.
 * Boxes beside each other get a straight line, boxes above each other one from edge to edge.
 */
export function ends(a: Rect, b: Rect, y?: number): { x1: number; y1: number; x2: number; y2: number } {
  const inside = (box: Rect, at: number) => Math.max(box.y + EDGE, Math.min(box.y + Math.max(EDGE, box.h - EDGE), at));
  const [left, right] = [Math.max(a.x, b.x), Math.min(a.x + a.w, b.x + b.w)];
  if (y === undefined && right - left > EDGE * 2) {
    const x = (left + right) / 2;
    return a.y < b.y ? { x1: x, y1: a.y + a.h, x2: x, y2: b.y } : { x1: x, y1: a.y, x2: x, y2: b.y + b.h };
  }
  const forward = b.x + b.w / 2 > a.x + a.w / 2;
  const y1 = y === undefined ? inside(a, inside(b, a.y + EDGE)) : a.y + y;
  return { x1: forward ? a.x + a.w : a.x, y1, x2: forward ? b.x : b.x + b.w, y2: inside(b, y1) };
}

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
const OUT = 18;
/** How many boxes a line runs under. */
const under = (points: Point[], boxes: Rect[]) =>
  boxes.filter((box) => points.some(([x, y], i) => {
    const next = points[i + 1];
    return next && Math.max(x, next[0]) > box.x + 2 && Math.min(x, next[0]) < box.x + box.w - 2 && Math.max(y, next[1]) > box.y + 2 && Math.min(y, next[1]) < box.y + box.h - 2;
  })).length;
const lengthOf = (points: Point[]) => points.reduce((sum, [x, y], i) => (i ? sum + Math.abs(x - points[i - 1]![0]) + Math.abs(y - points[i - 1]![1]) : 0), 0);

/**
 * All lines of the map, planned together: lines from one box do not lie on each other or cross where that can be helped,
 * and go round the boxes in between. `y` is how far down in its first box a line has to start. `down`: it may start at the
 * lower or upper edge instead, when the other box is there.
 */
export function route(lines: { from: string; to: string; y?: number; down?: boolean }[], rects: ReadonlyMap<string, Rect>): ({ path: string; x: number; y: number; mid: { x: number; y: number } } | undefined)[] {
  const all = lines.map((line) => {
    const [a, b] = [rects.get(line.from), rects.get(line.to)];
    if (!a || !b) return undefined;
    const below = b.y >= a.y + a.h || b.y + b.h <= a.y;
    const shared = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
    const at = ends(a, b, line.down && below && shared > EDGE * 2 ? undefined : line.y);
    const upright = at.x1 === at.x2 && at.y1 !== at.y2;
    const dir = at.x1 === a.x ? -1 : 1;
    const points: Point[] = [[at.x1, at.y1], [at.x2, at.y2]];
    // Above or below, and not far enough aside: from side to side it would run back under its own box.
    const bent = !upright && below && (at.x2 - at.x1) * dir < OUT;
    return { line, a, b, ...at, upright, bent, dir, turn: (at.x1 + at.x2) / 2, points };
  });
  const bends = new Map<string, number>();
  for (const one of all) {
    if (!one?.bent) continue;
    const { a, b, y1 } = one;
    const edge = b.y > a.y ? b.y : b.y + b.h;
    /** Out at one side, and straight into the box where it sticks out there. */
    const corner = (dir: number): Point[] | undefined => {
      const x1 = dir > 0 ? a.x + a.w : a.x;
      const n = bends.get(`${one.line.from} ${dir}`) ?? 0;
      const x = dir > 0 ? Math.max(x1 + OUT, b.x + EDGE) + n * APART : Math.min(x1 - OUT, b.x + b.w - EDGE) - n * APART;
      return x >= b.x + EDGE && x <= b.x + b.w - EDGE ? [[x1, y1], [x, y1], [x, edge]] : undefined;
    };
    const round = (dir: number): Point[] => {
      const n = bends.get(`${one.line.from} ${dir}`) ?? 0;
      const x = (dir > 0 ? Math.max(a.x + a.w, b.x + b.w) + OUT : Math.min(a.x, b.x) - OUT) + dir * n * APART;
      const y2 = b.y + Math.min(EDGE, b.h / 2);
      return [[dir > 0 ? a.x + a.w : a.x, y1], [x, y1], [x, y2], [dir > 0 ? b.x + b.w : b.x, y2]];
    };
    one.points = corner(one.dir) ?? corner(-one.dir) ?? round(one.dir);
    one.dir = one.points[0]![0] === a.x ? -1 : 1;
    const key = `${one.line.from} ${one.dir}`;
    bends.set(key, (bends.get(key) ?? 0) + 1);
  }
  const sides = new Map<string, NonNullable<(typeof all)[number]>[]>();
  for (const one of all) if (one && !one.upright && !one.bent) sides.set(`${one.line.from} ${one.dir}`, [...(sides.get(`${one.line.from} ${one.dir}`) ?? []), one]);

  for (const side of sides.values()) {
    side.sort((a, b) => a.y1 - b.y1 || a.b.y - b.b.y);
    side.forEach((one, i) => {
      const before = side[i - 1];
      if (before && one.y1 < before.y1 + APART && before.y1 + APART < one.a.y + one.a.h) {
        one.y1 = before.y1 + APART;
        one.y2 = Math.max(one.b.y + EDGE, Math.min(one.b.y + Math.max(EDGE, one.b.h - EDGE), one.y1));
      }
    });
    // Going down, the lowest one turns first. Going up, the highest. Then none has to cross another.
    const turning = side.filter((one) => one.y1 !== one.y2);
    const order = [...turning.filter((one) => one.y2 < one.y1), ...turning.filter((one) => one.y2 > one.y1).reverse()];
    const gap = Math.min(...order.map((one) => Math.max(0, (one.x2 - one.x1) * one.dir)));
    const step = Math.min(APART + 2, gap / (order.length + 1));
    order.forEach((one, i) => (one.turn = one.x1 + one.dir * (gap / 2 + (i - (order.length - 1) / 2) * step)));
  }

  /** The long parts of lines that have their place, so another one from somewhere else goes beside them. */
  const taken: { x: number; from: number; to: number; box: string }[] = [];
  const channels: { y: number; from: number; to: number }[] = [];
  return all.map((one) => {
    if (!one) return undefined;
    const { a, b, dir } = one;
    const others = [...rects].filter(([id]) => id !== one.line.from && id !== one.line.to).map(([, rect]) => rect);
    if (!one.upright && !one.bent && one.y1 !== one.y2) {
      const [from, to] = [Math.min(one.y1, one.y2), Math.max(one.y1, one.y2)];
      const free = (x: number) => !taken.some((it) => it.box !== one.line.from && Math.abs(it.x - x) < APART - 1 && it.from < to && it.to > from);
      const room = Math.abs(one.x2 - one.x1) / 2 - 12;
      const found = [0, 1, -1, 2, -2, 3, -3].map((n) => one.turn + n * APART).find((x) => Math.abs(x - (one.x1 + one.x2) / 2) <= Math.max(room, 0) && free(x));
      one.turn = found ?? one.turn;
      one.points = [[one.x1, one.y1], [one.turn, one.y1], [one.turn, one.y2], [one.x2, one.y2]];
    }
    const cost = (points: Point[]) => under(points, others) * 2000 + lengthOf(points) + points.length * 20;
    if (under(one.points, others)) {
      let best = one.points;
      const ways: Point[][] = [];
      if (one.upright || one.bent) {
        const y = (box: Rect) => (box === a && one.bent ? one.y1 : box.y + Math.min(EDGE, box.h / 2));
        for (const x of [Math.max(a.x + a.w, b.x + b.w) + OUT, Math.min(a.x, b.x) - OUT]) {
          const right = x > a.x;
          ways.push([[right ? a.x + a.w : a.x, y(a)], [x, y(a)], [x, y(b)], [right ? b.x + b.w : b.x, y(b)]]);
        }
      } else {
        const [low, high] = [Math.min(one.x1, one.x2), Math.max(one.x1, one.x2)];
        const middle = (one.y1 + one.y2) / 2;
        const between = others.filter((box) => box.x < high && box.x + box.w > low).flatMap((box) => [box.y - 14, box.y + box.h + 14]);
        const near = between.sort((p, q) => Math.abs(p - middle) - Math.abs(q - middle)).slice(0, 24);
        const [out, into] = [one.x1 + dir * 18, one.x2 - dir * 18];
        for (const y of near) {
          const lane = [0, 1, -1].map((n) => y + n * 5).find((y) => !channels.some((it) => Math.abs(it.y - y) < 4 && it.from < high && it.to > low)) ?? y;
          for (const turn of [one.turn, out]) ways.push([[one.x1, one.y1], [turn, one.y1], [turn, lane], [into, lane], [into, one.y2], [one.x2, one.y2]]);
        }
      }
      for (const way of ways) if (cost(way) < cost(best)) best = way;
      one.points = best;
    }
    one.points.forEach(([x, y], i) => {
      const next = one.points[i + 1];
      if (!next) return;
      if (next[0] === x) taken.push({ x, from: Math.min(y, next[1]), to: Math.max(y, next[1]), box: one.line.from });
      else if (i > 0 && i < one.points.length - 2) channels.push({ y, from: Math.min(x, next[0]), to: Math.max(x, next[0]) });
    });
    // The middle of its longest part, where something can be put on it.
    const [from, to] = one.points.slice(1).map((next, i) => [one.points[i]!, next] as const).reduce((best, part) => (lengthOf([...part]) > lengthOf([...best]) ? part : best));
    return { path: through(one.points), x: one.points[0]![0], y: one.points[0]![1], mid: { x: (from[0] + to[0]) / 2, y: (from[1] + to[1]) / 2 } };
  });
}
