/** Where things go on the map. Plain arithmetic: no page, no conversations. */
export type Rect = { x: number; y: number; w: number; h: number };
export type Box = { id: string; parent?: string; w: number; h: number; at?: { x: number; y: number } };

const BESIDE = 110;
const GAP = 24;

const touches = (a: Rect, b: Rect, gap = 20) =>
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

/** A line with square corners from the side of one box to the side of another. `shift` keeps lines beside each other apart. */
export function wire(x1: number, y1: number, x2: number, y2: number, shift = 0): string {
  const middle = (x1 + x2) / 2 + (Math.abs(x2 - x1) > 80 ? shift : 0);
  const [sx, sy] = [Math.sign(x2 - x1) || 1, Math.sign(y2 - y1) || 1];
  const r = Math.min(5, Math.abs(y2 - y1) / 2, Math.abs(x2 - x1) / 2);
  if (r < 1) return `M${x1} ${y1}L${x2} ${y2}`;
  return `M${x1} ${y1}L${middle - sx * r} ${y1}Q${middle} ${y1} ${middle} ${y1 + sy * r}L${middle} ${y2 - sy * r}Q${middle} ${y2} ${middle + sx * r} ${y2}L${x2} ${y2}`;
}
