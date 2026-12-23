import { expect, test } from "bun:test";
import { align, allOnGrid, around, spread, holds, within, type Box, beside, ends, inBand, nearest, organize, place, type Rect, settle, shift, route, snapped } from "../src/page/layout.ts";

const overlaps = (rects: Map<string, Rect>) => {
  const all = [...rects.values()];
  return all.some((a, i) => all.slice(i + 1).some((b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y));
};
/** 200 conversations, each branching from an earlier one. */
const many: Box[] = Array.from({ length: 200 }, (_, i) => ({ id: `${i}`, parent: i ? `${Math.floor(i / 3)}` : undefined, w: 320, h: 60 + ((i * 37) % 300) }));

test("new boxes go beside their parent and never on top of another", () => {
  const placed = place(many);
  expect(placed.get("1")).toMatchObject({ x: 430, y: 0 });
  expect(placed.size).toBe(200);
  expect(overlaps(placed)).toBe(false);
});

test("a box that grew pushes others away, and keeps its own place", () => {
  const placed = place(many);
  placed.set("5", { ...placed.get("5")!, h: 900 });
  const settled = settle(placed, "5");
  expect(settled.get("5")).toEqual(placed.get("5")!);
  expect(overlaps(settled)).toBe(false);
});

test("organizing keeps every box apart and branches in order", () => {
  const tidy = organize(many);
  expect(tidy.size).toBe(200);
  expect(overlaps(tidy)).toBe(false);
  expect(tidy.get("4")!.y).toBeLessThan(tidy.get("5")!.y);
});

test("tidying puts what is attached left of its conversation, and nothing overlaps", () => {
  const boxes: Box[] = [{ id: "a", w: 330, h: 300 }, { id: "b", parent: "a", w: 330, h: 200 }];
  const places = organize(boxes);
  beside([{ id: "x", w: 250, h: 200, to: "a" }, { id: "y", w: 250, h: 200, to: "a" }, { id: "z", w: 250, h: 100, to: "b" }, { id: "loose", w: 250, h: 100 }], places);
  expect(places.get("x")!.x).toBeLessThan(places.get("a")!.x - 250);
  expect(places.get("y")!.y).toBeGreaterThan(places.get("x")!.y);
  expect(overlaps(places)).toBe(false);
});

test("a dropped box takes the nearest free place, also upwards, and nothing else moves", () => {
  const above = { x: 0, y: 0, w: 300, h: 200 };
  const drop = { x: 10, y: 180, w: 250, h: 100 };
  expect(nearest(drop, [above])).toEqual({ ...drop, y: 212 });
  expect(nearest({ ...drop, y: -70 }, [above])).toEqual({ ...drop, y: -112 });
  expect(nearest({ ...drop, y: 600 }, [above])).toEqual({ ...drop, y: 600 });
  const placed = place(many);
  for (const y of [0, 500, 2000]) {
    const spot = nearest({ x: 450, y, w: 250, h: 150 }, [...placed.values()]);
    const all = new Map(placed).set("dropped", spot);
    expect(overlaps(all)).toBe(false);
    // Nothing has to give way for it.
    expect(settle(all)).toEqual(settle(placed).set("dropped", spot));
  }
});

test("a line enters a box where it is closest", () => {
  const from = { x: 0, y: 0, w: 300, h: 900 };
  const beside = { x: 400, y: 200, w: 300, h: 600 };
  expect(ends(from, beside, 500)).toEqual({ x1: 300, y1: 500, x2: 400, y2: 500 });
  // Above and below: the nearest end of the side, not always the top.
  expect(ends(from, { ...beside, y: 0, h: 180 }, 500)).toEqual({ x1: 300, y1: 500, x2: 400, y2: 164 });
  expect(ends(from, { ...beside, y: 700 }, 500).y2).toBe(716);
  // From the left side when the other box is on the left.
  expect(ends(beside, from, 100)).toEqual({ x1: 400, y1: 300, x2: 300, y2: 300 });
  // Items have no row to start from: straight when they share a height, and straight down when one is below the other.
  expect(ends({ x: 0, y: 300, w: 250, h: 100 }, beside)).toEqual({ x1: 250, y1: 316, x2: 400, y2: 316 });
  expect(ends({ x: 420, y: 900, w: 200, h: 100 }, beside)).toEqual({ x1: 520, y1: 900, x2: 520, y2: 800 });
});

/** The straight parts of a path, without its round corners. */
const partsOf = (path: string) => {
  const points = [...path.matchAll(/(?:[ML]|Q[-\d.]+ [-\d.]+ )([-\d.]+) ([-\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])] as const);
  return points.slice(1).map((to, i) => ({ x: Math.min(points[i]![0], to[0]), y: Math.min(points[i]![1], to[1]), X: Math.max(points[i]![0], to[0]), Y: Math.max(points[i]![1], to[1]) }));
};
const touches = (a: string, b: string) => partsOf(a).some((p) => partsOf(b).some((q) => p.x <= q.X && q.x <= p.X && p.y <= q.Y && q.y <= p.Y));

test("branches of one box neither share a line nor cross", () => {
  const rects = new Map(Object.entries({ a: { x: 0, y: 0, w: 300, h: 800 }, one: { x: 600, y: 0, w: 300, h: 370 }, two: { x: 600, y: 440, w: 300, h: 700 }, three: { x: 600, y: 1200, w: 300, h: 300 } }));
  const ways = route([{ from: "a", to: "three", y: 290 }, { from: "a", to: "one", y: 160 }, { from: "a", to: "two", y: 160 }], rects).map((way) => way!.path);
  expect(touches(ways[0]!, ways[1]!)).toBe(false);
  expect(touches(ways[0]!, ways[2]!)).toBe(false);
  expect(touches(ways[1]!, ways[2]!)).toBe(false);
});

test("a line goes round the box in between, and stays straight when nothing is there", () => {
  const [a, wall, b] = [{ x: 0, y: 0, w: 300, h: 300 }, { x: 400, y: -50, w: 300, h: 400 }, { x: 800, y: 0, w: 300, h: 300 }];
  const under = (path: string) => partsOf(path).some((p) => p.X > wall.x && p.x < wall.x + wall.w && p.Y > wall.y && p.y < wall.y + wall.h);
  const line = [{ from: "a", to: "b", y: 100 }];
  expect(route(line, new Map([["a", a], ["b", b]]))[0]!.path).toBe("M300 100L800 100");
  expect(under(route(line, new Map([["a", a], ["wall", wall], ["b", b]]))[0]!.path)).toBe(false);
  // One above the other, with a box between them.
  const [top, mid, low] = [{ x: 400, y: -500, w: 300, h: 100 }, wall, { x: 400, y: 500, w: 300, h: 100 }];
  expect(under(route([{ from: "top", to: "low" }], new Map([["top", top], ["mid", mid], ["low", low]]))[0]!.path)).toBe(false);
  expect(route([{ from: "a", to: "gone" }], new Map([["a", a]]))).toEqual([undefined]);
});

test("a box goes to the closest corner of the grid that is free", () => {
  expect(snapped({ x: 35, y: -10, w: 100, h: 50 }, [])).toMatchObject({ x: 24, y: 0 });
  const wall = { x: 0, y: 0, w: 130, h: 200 };
  const at = snapped({ x: 131, y: 50, w: 100, h: 50 }, [wall]);
  expect([at.x % 24, at.y % 24, at.x >= 130]).toEqual([0, 0, true]);
});

test("all boxes on the grid still leave room between them", () => {
  const all = allOnGrid(organize(many));
  expect(overlaps(all)).toBe(false);
  expect([...all.values()].every((one) => one.x % 24 === 0 && one.y % 24 === 0)).toBe(true);
  expect(settle(all)).toEqual(all);
});

test("a line to a box partly below its own never runs under it, and starts where its dot is", () => {
  const a = { x: 0, y: 0, w: 300, h: 460 };
  const hidden = (path: string, box: typeof a) => partsOf(path).some((p) => p.X > box.x + 1 && p.x < box.x + box.w - 1 && p.Y > box.y + 1 && p.y < box.y + box.h - 1);
  for (const x of [-400, -280, -200, 0, 100, 220, 290, 310]) {
    const b = { x, y: 560, w: 250, h: 40 };
    for (const down of [true, false]) {
      const way = route([{ from: "a", to: "b", y: 100, down }], new Map([["a", a], ["b", b]]))[0]!;
      expect(hidden(way.path, a)).toBe(false);
      expect(hidden(way.path, b)).toBe(false);
      expect(way.path.startsWith(`M${way.x} ${way.y}`)).toBe(true);
    }
  }
  // Made by an answer, and right below: straight down.
  expect(route([{ from: "a", to: "b", y: 100, down: true }], new Map([["a", a], ["b", { x: 200, y: 560, w: 250, h: 40 }]]))[0]!.path).toBe("M250 460L250 560");
  // Two branches below do not lie on each other.
  const two = route([{ from: "a", to: "b", y: 130 }, { from: "a", to: "c", y: 100 }], new Map([["a", a], ["b", { x: 200, y: 560, w: 250, h: 40 }], ["c", { x: 200, y: 700, w: 250, h: 40 }]])).map((way) => way!.path);
  expect(touches(two[0]!, two[1]!)).toBe(false);
});

test("boxes that move together keep their distances and end where nothing is in the way", () => {
  const box = (x: number, y: number) => ({ x, y, w: 100, h: 100 });
  const moving = [box(0, 0), box(300, 0)];
  // Something between them is no reason to move on.
  expect(shift(moving, [box(150, 0)])).toEqual({ x: 0, y: 0 });
  const by = shift(moving, [box(310, 50)]);
  expect([Math.abs(by.x) % 24, Math.abs(by.y) % 24]).toEqual([0, 0]);
  const at = new Map([...moving.map((one) => ({ ...one, x: one.x + by.x, y: one.y + by.y })), box(310, 50)].map((one, i) => [`${i}`, one]));
  expect(overlaps(at)).toBe(false);
  const wall = { x: -5000, y: -5000, w: 10000, h: 10000 };
  expect(shift(moving, [wall]).y).toBeGreaterThan(5000);
});

test("a frame takes the boxes it touches, whichever way it is drawn", () => {
  const boxes = new Map(Object.entries({ a: { x: 0, y: 0, w: 100, h: 100 }, b: { x: 200, y: 0, w: 100, h: 100 }, c: { x: 0, y: 300, w: 100, h: 100 } }));
  expect([inBand({ x: -10, y: -10 }, { x: 210, y: 20 }, boxes), inBand({ x: 50, y: 350 }, { x: 40, y: 50 }, boxes), inBand({ x: 110, y: 110 }, { x: 150, y: 150 }, boxes)]).toEqual([["a", "b"], ["a", "c"], []]);
});

test("a frame holds the boxes with their middle in it, and fits around them on the grid", () => {
  const boxes = new Map<string, Rect>([["in", { x: 50, y: 50, w: 100, h: 100 }], ["mostly", { x: 330, y: 50, w: 120, h: 100 }], ["barely", { x: 380, y: 50, w: 200, h: 100 }]]);
  const frame = { x: 0, y: 0, w: 400, h: 200 };
  expect(within(frame, boxes)).toEqual(["in", "mostly"]);
  const fitted = around([boxes.get("in")!, boxes.get("mostly")!]);
  expect([fitted.x, fitted.y, fitted.w, fitted.h].every((at) => at % 24 === 0)).toBe(true);
  expect([holds(fitted, boxes.get("in")!), holds(fitted, boxes.get("mostly")!), holds(frame, boxes.get("mostly")!)]).toEqual([true, true, false]);
});

test("collapsed boxes fit on every second line of the grid", () => {
  const above = { x: 0, y: 0, w: 250, h: 34 };
  expect(snapped({ x: 3, y: 50, w: 250, h: 34 }, [above])).toMatchObject({ x: 0, y: 48 });
});

test("aligning and spacing keep the order, and never put boxes on each other", () => {
  const boxes = new Map<string, Rect>([["a", { x: 48, y: 0, w: 100, h: 50 }], ["b", { x: 240, y: 24, w: 100, h: 50 }], ["c", { x: 480, y: 240, w: 100, h: 50 }]]);
  const [left, top, down] = [align(boxes, "x"), align(boxes, "y"), spread(boxes, "y")];
  expect([...left.values()].map(({ x, y }) => [x, y])).toEqual([[48, 0], [48, 72], [48, 240]]);
  expect([...top.values()].map(({ x, y }) => [x, y])).toEqual([[48, 0], [240, 0], [480, 0]]);
  expect([...down.values()].map(({ y }) => y)).toEqual([0, 120, 240]);
  const tight = spread(new Map([...boxes].map(([id, box]) => [id, { ...box, x: 0, y: box.y / 10 }])), "y");
  expect([overlaps(left), overlaps(top), overlaps(tight)]).toEqual([false, false, false]);
});
