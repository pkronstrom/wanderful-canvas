import { middleOf, sideAt } from "../src/page/edge-dot.tsx";
import { expect, test } from "bun:test";
import { type Area, belongs, COLUMN, landing, stack, align, allOnGrid, around, atCorner, spread, holds, within, type Box, beside, inBand, nearest, organize, place, type Rect, settle, shift, route, snapped } from "../src/page/layout.ts";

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

/** The straight parts of a path, without its round corners. */
const partsOf = (path: string) => {
  const points = [...path.matchAll(/(?:[ML]|Q[-\d.]+ [-\d.]+ )([-\d.]+) ([-\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])] as const);
  return points.slice(1).map((to, i) => ({ x: Math.min(points[i]![0], to[0]), y: Math.min(points[i]![1], to[1]), X: Math.max(points[i]![0], to[0]), Y: Math.max(points[i]![1], to[1]) }));
};
const touches = (a: string, b: string) => partsOf(a).some((p) => partsOf(b).some((q) => p.x <= q.X && q.x <= p.X && p.y <= q.Y && q.y <= p.Y));

test("lines of one box leave from the middle of its edge and share their way, lines of others do not", () => {
  const rects = new Map(Object.entries({ a: { x: 0, y: 0, w: 300, h: 800 }, one: { x: 600, y: 0, w: 300, h: 200 }, two: { x: 600, y: 300, w: 300, h: 300 }, three: { x: 600, y: 700, w: 300, h: 300 } }));
  const ways = route(["one", "two", "three"].map((to) => ({ from: "a", to })), rects);
  expect(ways.map((way) => [way!.x, way!.y])).toEqual([[300, 400], [300, 400], [300, 400]]);
  // The one beside it is straight, the others part from it at the same place and go in at the middle.
  expect(ways[1]!.path).toBe("M300 400L600 400");
  const turns = [ways[0]!, ways[2]!].map((way) => partsOf(way.path).find((part) => part.x === part.X)!.x);
  expect(turns[0]).toBe(turns[1]!);
  expect([ways[0]!.path.endsWith("L600 100"), ways[2]!.path.endsWith("L600 850")]).toEqual([true, true]);
  // What cuts a line stands on a part that is only its own.
  expect(new Set(ways.map((way) => `${way!.mid.x} ${way!.mid.y}`)).size).toBe(3);
  // About two passages: each has its own way.
  const [p, q] = route([{ from: "a", to: "three", y: 290 }, { from: "a", to: "two", y: 160 }], rects).map((way) => way!.path);
  expect(touches(p!, q!)).toBe(false);
});

test("a box behind a big one is reached the short way, and no line runs through the boxes it joins", () => {
  // As on a real canvas: an answer, a page beside it, and the notes it made behind the page.
  const rects = new Map(Object.entries({ talk: { x: 0, y: 0, w: 400, h: 1190 }, page: { x: 475, y: 0, w: 970, h: 1080 }, high: { x: 1555, y: 0, w: 390, h: 553 }, low: { x: 1555, y: 633, w: 390, h: 553 }, far: { x: 2000, y: 0, w: 390, h: 553 } }));
  const ways = route(["page", "high", "low", "far"].map((to) => ({ from: "talk", to })), rects);
  const ends = ["page", "high", "low", "far"].map((to) => [rects.get("talk")!, rects.get(to)!]);
  for (const [i, way] of ways.entries()) for (const box of ends[i]!) expect(partsOf(way!.path).some((p) => p.X > box.x + 1 && p.x < box.x + box.w - 1 && p.Y > box.y + 1 && p.y < box.y + box.h - 1)).toBe(false);
  expect(ways[0]!.path).toBe("M400 595L475 595");
  expect(ways.every((way) => way!.x === 400 && way!.y === 595)).toBe(true);
  // Behind the page, not round it.
  const long = (path: string) => partsOf(path).reduce((sum, one) => sum + one.X - one.x + one.Y - one.y, 0);
  expect(long(ways[1]!.path)).toBeLessThan(1400);
  expect(partsOf(ways[1]!.path).some((one) => one.y < 0 || one.Y > 1190)).toBe(false);
});

test("a line passes straight behind the box in between, and what is put on it stays in sight", () => {
  const [a, wall, b] = [{ x: 0, y: 0, w: 300, h: 300 }, { x: 400, y: -50, w: 300, h: 400 }, { x: 800, y: 0, w: 300, h: 300 }];
  const under = (path: string) => partsOf(path).some((p) => p.X > wall.x && p.x < wall.x + wall.w && p.Y > wall.y && p.y < wall.y + wall.h);
  const line = [{ from: "a", to: "b", y: 100 }];
  expect(route(line, new Map([["a", a], ["b", b]]))[0]!.path).toBe("M300 100L800 100");
  const behind = route(line, new Map([["a", a], ["wall", wall], ["b", b]]))[0]!;
  expect(behind.path).toBe("M300 100L800 100");
  expect(behind.mid.x < wall.x || behind.mid.x > wall.x + wall.w).toBe(true);
  // One above the other, with a box between them.
  const [top, mid, low] = [{ x: 400, y: -500, w: 300, h: 100 }, wall, { x: 400, y: 500, w: 300, h: 100 }];
  expect(under(route([{ from: "top", to: "low" }], new Map([["top", top], ["mid", mid], ["low", low]]))[0]!.path)).toBe(true);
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
    for (const y of [100, undefined]) {
      const way = route([{ from: "a", to: "b", y }], new Map([["a", a], ["b", b]]))[0]!;
      expect(hidden(way.path, a)).toBe(false);
      expect(hidden(way.path, b)).toBe(false);
      expect(way.path.startsWith(`M${way.x} ${way.y}`)).toBe(true);
    }
  }
  // Right below: straight down, as near to the middle as it can.
  expect(route([{ from: "a", to: "b" }], new Map([["a", a], ["b", { x: 200, y: 560, w: 250, h: 40 }]]))[0]!.path).toBe("M216 460L216 560");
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

test("the dot is in the middle of the border that the pointer is near, and gone when the pointer is far", () => {
  const rect = { x: 100, y: 0, w: 300, h: 1000 };
  expect(sideAt(rect, { x: 395, y: 200 }, 1)).toBe("right");
  expect(sideAt(rect, { x: 90, y: 900 }, 1)).toBe("left");
  expect(sideAt(rect, { x: 120, y: -10 }, 1)).toBe("top");
  expect(sideAt(rect, { x: 390, y: 1015 }, 1)).toBe("bottom");
  expect([{ x: 250, y: 200 }, { x: 440, y: 200 }, { x: 250, y: 1040 }].map((at) => sideAt(rect, at, 1))).toEqual([undefined, undefined, undefined]);
  // As near on the screen when the map is far away.
  expect(sideAt(rect, { x: 440, y: 200 }, 0.5)).toBe("right");
  expect([middleOf(rect, "right"), middleOf(rect, "left"), middleOf(rect, "top"), middleOf(rect, "bottom", 11)]).toEqual([{ x: 400, y: 500 }, { x: 100, y: 500 }, { x: 250, y: 0 }, { x: 250, y: 1011 }]);
});

test("a finger takes the corner of a box as well when the map is small", () => {
  const box = { x: 100, y: 100, w: 300, h: 200 };
  /** So many pixels of the screen outside the corner, or inside when below zero. */
  const by = (px: number, zoom: number, chosen: boolean, rect = box) => atCorner(rect, { x: rect.x + rect.w + px / zoom, y: rect.y + rect.h + px / zoom }, zoom, chosen);
  for (const zoom of [0.4, 1, 2]) {
    expect([-20, 20].map((px) => by(px, zoom, true))).toEqual([true, true]);
    expect([-20, 1].map((px) => by(px, zoom, false))).toEqual([true, false]);
    expect([-30, 30].map((px) => by(px, zoom, true))).toEqual([false, false]);
  }
  // Only near the corner, not along the edges, and never most of a tiny box.
  expect(atCorner(box, { x: 400, y: 150 }, 1, true)).toBe(false);
  expect(atCorner(box, { x: 150, y: 300 }, 1, true)).toBe(false);
  expect(atCorner(box, { x: 240, y: 190 }, 0.05, true)).toBe(false);
});

test("the boxes of a column stand below each other, and it is as high as they need", () => {
  const high: Record<string, number> = { a: 100, b: 50 };
  const { area, rects } = stack({ x: 24, y: 48, w: 288 }, ["a", "b"], (id) => high[id]!);
  expect([...rects]).toEqual([["a", { x: 36, y: 60, w: 264, h: 100 }], ["b", { x: 36, y: 172, w: 264, h: 50 }]]);
  expect(area).toMatchObject({ x: 24, y: 48, w: 288, h: 186 });
  expect(stack({ x: 0, y: 0, w: 288 }, [], () => 0).area.h).toBe(COLUMN.h);
  // Over the middle of a box is before it.
  expect([60, 109, 111, 230].map((y) => landing(area, ["a", "b"], rects, y))).toEqual([{ index: 0, y: 54 }, { index: 0, y: 54 }, { index: 1, y: 166 }, { index: 2, y: 228 }]);
});

test("a column holds its boxes however far it goes down, and belongs to the frame that it begins in", () => {
  const areas = new Map<string, Area>([["frame", { x: 0, y: 0, w: 400, h: 200 }], ["column", { x: 24, y: 24, w: 288, h: 900, boxes: ["low", "high"] }]]);
  const rects = new Map([["high", { x: 36, y: 36, w: 264, h: 100 }], ["low", { x: 36, y: 700, w: 264, h: 100 }], ["loose", { x: 320, y: 20, w: 60, h: 60 }], ["behind", { x: 36, y: 40, w: 264, h: 50 }]]);
  expect(belongs("column", areas, rects)).toEqual(["low", "high"]);
  expect(belongs("frame", areas, rects)).toEqual(["loose", "behind", "low", "high"]);
});

test("a column that grows pushes what is no part of it, and stays itself", () => {
  const boxes = new Map([["in", { x: 12, y: 12, w: 264, h: 300 }], ["under", { x: 0, y: 200, w: 200, h: 50 }], ["beside", { x: 400, y: 0, w: 200, h: 50 }]]);
  const settled = settle(boxes, undefined, new Set(["in"]), [{ x: 0, y: 0, w: 288, h: 324 }]);
  expect([settled.get("in")!.y, settled.get("under")!.y, settled.get("beside")!.y]).toEqual([12, 336, 0]);
});

test("a drawn line goes round what stands between, and does not lie on one that gives a box to a conversation", () => {
  const rects = new Map([["a", { x: 0, y: 600, w: 200, h: 100 }], ["talk", { x: 400, y: 300, w: 300, h: 150 }], ["b", { x: 450, y: 0, w: 200, h: 100 }]]);
  const [given, drawn] = route([{ from: "a", to: "talk" }, { from: "a", to: "b", drawn: true }], rects);
  const points = (path: string) => [...path.matchAll(/-?[\d.]+ -?[\d.]+/g)].map(([one]) => one.split(" ").map(Number) as [number, number]);
  expect(points(drawn!.path)[0]).not.toEqual(points(given!.path)[0]);
  const all = points(drawn!.path);
  // No straight part of it crosses the box in between.
  for (let at = 1; at < all.length; at++) {
    const [[x, y], [X, Y]] = [all[at - 1]!, all[at]!];
    expect(Math.min(x, X) < 700 && Math.max(x, X) > 400 && Math.min(y, Y) < 450 && Math.max(y, Y) > 300).toBe(false);
  }
});
