import { middleOf, sideAt } from "../src/page/edge-dot.tsx";
import { expect, test } from "bun:test";
import { type Area, belongs, COLUMN, landing, stack, align, allOnGrid, apart, around, grouped, atCorner, spread, holds, within, type Box, inBand, nearest, organize, place, type Rect, settle, shift, route, snapped } from "../src/page/layout.ts";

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

const span = (rects: Map<string, Rect>) => { const all = [...rects.values()]; return { w: Math.max(...all.map((one) => one.x + one.w)), h: Math.max(...all.map((one) => one.y + one.h)) }; };
test("organizing puts what was given to a box left of it and what came of it right, also in a branch", () => {
  const places = organize([
    { id: "a", w: 330, h: 300 }, { id: "b", parent: "a", w: 330, h: 200 }, { id: "x", w: 250, h: 200, to: ["a"] }, { id: "y", w: 250, h: 200, to: ["a", "b"] },
    { id: "z", w: 250, h: 100, to: ["b"] }, { id: "made", parent: "b", w: 250, h: 100 }, { id: "loose", w: 250, h: 100 }, { id: "gone", parent: "nobody", to: ["nobody"], w: 250, h: 100 },
  ]);
  const at = (id: string) => places.get(id)!;
  expect(places.size).toBe(8);
  for (const [left, right] of [["x", "a"], ["y", "a"], ["a", "z"], ["z", "b"], ["b", "made"]] as const) expect(at(left).x + at(left).w).toBeLessThan(at(right).x);
  // Right beside it, and not below the box that is there.
  expect([at("z").y, at("b").x - at("z").x]).toEqual([at("b").y, 384]);
  expect(overlaps(places)).toBe(false);
});

test("organizing keeps a canvas in the shape of a screen, with many boxes of one conversation and many of none", () => {
  const made: Box[] = Array.from({ length: 17 }, (_, i) => ({ id: `m${i}`, parent: "talk", w: 250, h: 120 + ((i * 53) % 200) }));
  const alone: Box[] = Array.from({ length: 20 }, (_, i) => ({ id: `l${i}`, w: 250, h: 100 + ((i * 71) % 240) }));
  for (const boxes of [[{ id: "talk", w: 330, h: 400 }, ...made], alone, [{ id: "talk", w: 330, h: 400 }, ...made, ...alone]]) {
    const { w, h } = span(organize(boxes));
    expect(w / h).toBeGreaterThan(0.7);
    expect(w / h).toBeLessThan(3);
  }
});

test("organizing again changes nothing, and boxes keep the order that they lie in", () => {
  const random = (i: number) => (i * 7919) % 1013;
  const boxes = Array.from({ length: 60 }, (_, i) => ({
    id: `${i}`, w: i % 4 ? 250 : 330, h: 70 + (random(i) % 400), at: { x: random(i + 100) * 3, y: random(i + 200) * 3 },
    parent: i % 4 === 1 ? `${random(i) % i}` : undefined, to: i % 4 === 2 ? [`${(random(i) % 15) * 4}`] : undefined,
  }));
  const ties = [["3", "7"], ["7", "11"], ["11", "3"], ["15", "4"], ["19", "19"], ["2", "23"]] as const;
  const once = organize(boxes, ties);
  expect([once.size, overlaps(once)]).toEqual([60, false]);
  expect(organize(boxes.map((box) => ({ ...box, at: once.get(box.id)! })), ties)).toEqual(once);
  const order = organize([{ id: "low", w: 250, h: 100, at: { x: 0, y: 500 } }, { id: "high", w: 250, h: 100, at: { x: 0, y: 0 } }]);
  expect([order.get("high"), order.get("low")]).toMatchObject([{ x: 0, y: 0 }, { x: 0, y: 120 }]);
});

test("a line that somebody drew holds boxes together that nothing else does", () => {
  const alone = (id: string) => ({ id, w: 250, h: 100 });
  const places = organize([alone("a"), alone("far"), alone("b"), alone("c")], [["a", "b"], ["b", "c"], ["c", "a"]]);
  expect(["a", "b", "c"].map((id) => places.get(id)!.y)).toEqual([0, 0, 0]);
  expect(places.get("c")!.x).toBeGreaterThan(places.get("b")!.x);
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

test("lines fan out at the edge, while a branch stays level with its passage", () => {
  const rects = new Map(Object.entries({ a: { x: 0, y: 0, w: 300, h: 800 }, one: { x: 600, y: 0, w: 300, h: 200 }, two: { x: 600, y: 300, w: 300, h: 300 }, three: { x: 600, y: 700, w: 300, h: 300 } }));
  const ways = route(["one", "two", "three"].map((to) => ({ from: "a", to })), rects);
  const starts = ways.map((way) => way!.y);
  expect(ways.every((way) => way!.x === 300)).toBe(true);
  expect(starts[0]! + 8).toBeLessThanOrEqual(starts[1]!);
  expect(starts[1]! + 8).toBeLessThanOrEqual(starts[2]!);
  expect(ways[1]!.path).toBe("M300 400L600 400");
  // What cuts a line stands on a part that is only its own.
  expect(new Set(ways.map((way) => `${way!.mid.x} ${way!.mid.y}`)).size).toBe(3);
  // About two passages: each has its own way.
  const [p, q] = route([{ from: "a", to: "three", y: 290 }, { from: "a", to: "two", y: 160 }], rects).map((way) => way!.path);
  expect(p).toStartWith("M300 290");
  expect(q).toStartWith("M300 160");
  expect(touches(p!, q!)).toBe(false);
});

test("a box behind a big one is reached the short way, and no line runs through the boxes it joins", () => {
  // As on a real canvas: an answer, a page beside it, and the notes it made behind the page.
  const rects = new Map(Object.entries({ talk: { x: 0, y: 0, w: 400, h: 1190 }, page: { x: 475, y: 0, w: 970, h: 1080 }, high: { x: 1555, y: 0, w: 390, h: 553 }, low: { x: 1555, y: 633, w: 390, h: 553 }, far: { x: 2000, y: 0, w: 390, h: 553 } }));
  const ways = route(["page", "high", "low", "far"].map((to) => ({ from: "talk", to })), rects);
  const ends = ["page", "high", "low", "far"].map((to) => [rects.get("talk")!, rects.get(to)!]);
  for (const [i, way] of ways.entries()) for (const box of ends[i]!) expect(partsOf(way!.path).some((p) => p.X > box.x + 1 && p.x < box.x + box.w - 1 && p.Y > box.y + 1 && p.y < box.y + box.h - 1)).toBe(false);
  // Even with a tall wall the route stays local.
  expect(ways[0]!.path).toMatch(/^M400 (\d+)L475 \1$/);
  expect(partsOf(ways[1]!.path).some((part) => part.x < 1445 && part.X > 475 && part.y < 1080 && part.Y > 0)).toBe(false);
  const long = (path: string) => partsOf(path).reduce((sum, one) => sum + one.X - one.x + one.Y - one.y, 0);
  expect(long(ways[1]!.path)).toBeLessThan(2000);
  expect(partsOf(ways[1]!.path).some((one) => one.y < -60 || one.Y > 1250)).toBe(false);
});

test("a line goes around a blocker in either direction and its label stays in sight", () => {
  const [a, wall, b] = [{ x: 0, y: 0, w: 300, h: 300 }, { x: 400, y: -50, w: 300, h: 400 }, { x: 800, y: 0, w: 300, h: 300 }];
  const under = (path: string) => partsOf(path).some((p) => p.X > wall.x && p.x < wall.x + wall.w && p.Y > wall.y && p.y < wall.y + wall.h);
  const line = [{ from: "a", to: "b", y: 100 }];
  expect(route(line, new Map([["a", a], ["b", b]]))[0]!.path).toBe("M300 100L800 100");
  const behind = route(line, new Map([["a", a], ["wall", wall], ["b", b]]))[0]!;
  expect(behind.path).toStartWith("M300 100");
  expect(under(behind.path)).toBe(false);
  expect(behind.mid.x < wall.x || behind.mid.x > wall.x + wall.w || behind.mid.y < wall.y || behind.mid.y > wall.y + wall.h).toBe(true);
  // One above the other, with a box between them.
  const [top, mid, low] = [{ x: 400, y: -500, w: 300, h: 100 }, wall, { x: 400, y: 500, w: 300, h: 100 }];
  expect(under(route([{ from: "top", to: "low" }], new Map([["top", top], ["mid", mid], ["low", low]]))[0]!.path)).toBe(false);
  expect(route([{ from: "a", to: "gone" }], new Map([["a", a]]))).toEqual([undefined]);
});

test("a small blocker between tall boxes only needs a local detour", () => {
  const rects = new Map([["a", { x: 0, y: 0, w: 360, h: 800 }], ["b", { x: 860, y: 0, w: 360, h: 800 }], ["wall", { x: 520, y: 350, w: 180, h: 100 }]]);
  const way = route([{ from: "a", to: "b" }], rects)[0]!;
  expect(Math.abs(way.mid.y - 400)).toBeGreaterThan(50);
  expect(Math.abs(way.mid.y - 400)).toBeLessThan(90);
});

test("parallel lines use separate lanes, and moving a distant box does not reroute them", () => {
  const box = (x: number, y: number) => ({ x, y, w: 240, h: 160 });
  const rects = new Map([["a", box(0, 0)], ["b", box(800, 0)], ["wall", { ...box(400, 0), h: 500 }], ["c", box(0, 600)], ["d", box(800, 600)]]);
  const lines = [{ from: "c", to: "d" }, { from: "a", to: "b" }, { from: "a", to: "b" }];
  const ways = route(lines, rects);
  const [p, q] = ways.slice(1).map((way) => way!.path);
  expect(touches(p!, q!)).toBe(false);
  const lane = (path: string) => partsOf(path).find(({ x, X }) => x <= 400 && X >= 640)!.y;
  const gap = Math.abs(lane(p!) - lane(q!));
  expect(gap).toBeGreaterThanOrEqual(8);
  expect(gap).toBeLessThanOrEqual(16);
  rects.get("c")!.x += 3;
  expect(route(lines, rects).slice(1)).toEqual(ways.slice(1));
});

test("nudging a blocker keeps the detour on the same side", () => {
  const box = (x: number) => ({ x, y: 0, w: 200, h: 140 });
  const rects = new Map([["a", box(0)], ["wall", box(300)], ["b", box(600)]]);
  const lane = () => route([{ from: "a", to: "b" }], rects)[0]!.mid.y;
  const before = lane();
  rects.get("wall")!.y -= 3;
  expect(Math.abs(lane() - before)).toBeLessThanOrEqual(3);
});

test("frames and columns are endpoints but do not obstruct lines to their boxes", () => {
  const rects = new Map([["pin", { x: 0, y: 40, w: 20, h: 20 }], ["in", { x: 400, y: 0, w: 240, h: 100 }]]);
  const areas = new Map([["frame", { x: 360, y: -40, w: 320, h: 180 }]]);
  const way = (to: string) => route([{ from: "pin", to, drawn: true }], rects, areas)[0]!.path;
  expect(way("in")).toStartWith("M20 50C");
  expect(way("in")).toEndWith(" 400 50");
  expect(way("frame")).toEndWith(" 360 50");
});

test("two row connections fit side by side in a 40px gap", () => {
  const rects = new Map(Object.entries({ talk: { x: 0, y: 0, w: 420, h: 422 }, one: { x: 460, y: 210, w: 250, h: 110 }, two: { x: 460, y: 332, w: 250, h: 110 } }));
  const ways = route([{ from: "talk", to: "one", y: 160 }, { from: "talk", to: "two", y: 120 }], rects);
  for (const way of ways) expect(partsOf(way!.path).every((part) => part.x >= 420 && part.X <= 460)).toBe(true);
  expect(Math.abs(ways[0]!.mid.x - ways[1]!.mid.x)).toBeGreaterThanOrEqual(10);
});

// Approximate canvas coordinates from the tidy and scattered trip screenshots.
type Trip = Record<string, [number, number, number, number]>;
const tidyTrip: Trip = {
  talk: [0, 0, 420, 422], map: [-560, 0, 520, 500], packing: [480, 0, 290, 194], bus: [480, 368, 290, 216],
  lasagna: [530, 206, 250, 150], meal: [530, 596, 250, 330], dahl: [530, 938, 250, 144],
  left: [-560, 560, 290, 144], middle: [-240, 560, 290, 144], right: [80, 560, 290, 114],
};
const scattered: Trip = {
  talk: [0, 0, 300, 430], map: [-900, -40, 300, 262], sauna: [-480, -100, 300, 214],
  bus: [-1420, 80, 300, 225], packing: [180, 780, 300, 205], lasagna: [-650, 380, 300, 152],
  left: [-140, 460, 300, 148], middle: [80, -420, 300, 148], lanko: [-1200, 580, 300, 118],
  meal: [-520, -460, 300, 292], dahl: [-1520, -300, 300, 148], directions: [500, -160, 300, 118],
};

function tripRects(boxes: Trip, width = 0, height = 0) {
  return new Map(Object.entries(boxes).map(([id, [x, y, w, h]]) => [id, { x, y, w: w + width, h: h + height }]));
}

function trip(boxes: Trip, width = 0, height = 0) {
  const rects = tripRects(boxes, width, height);
  const lines = ["packing", "bus", "map", "left", "middle", rects.has("right") ? "right" : "lanko", "meal", "lasagna", "dahl"].map((to) => ({ from: "talk", to }));
  if (rects.has("directions")) lines.push({ from: "bus", to: "directions" });
  const ways = route(lines, rects);
  return (to: string) => ways[lines.findIndex((line) => line.to === to)]!;
}

test("the recipe takes the short gap to its facing edge, even between closely spaced boxes", () => {
  for (const width of [0, 6, 12]) for (let height = 0; height <= 12; height++) {
    const way = trip(tidyTrip, width, height)("lasagna");
    expect(way.path).toBe(`M${420 + width} ${way.y}L530 ${way.y}`);
  }
});

test("exits below the conversation follow the order of the huts", () => {
  const ways = ["left", "middle", "right"].map(trip(tidyTrip));
  expect(ways.map((way) => way.y)).toEqual([422, 422, 422]);
  for (const [i, way] of ways.entries()) for (const next of ways.slice(i + 1)) {
    expect(way.x + 10).toBeLessThanOrEqual(next.x);
    expect(touches(way.path, next.path)).toBe(false);
  }
});

test("turning the arrows around keeps the same ordered exits at the conversation", () => {
  const rects = tripRects(tidyTrip);
  const huts = ["left", "middle", "right"];
  const out = route(huts.map((to) => ({ from: "talk", to })), rects);
  const back = route(huts.map((from) => ({ from, to: "talk" })), rects);
  for (const [i, way] of out.entries()) {
    expect(back[i]!.path).toEndWith(`L${way!.x} ${way!.y}`);
    expect(back[i]!.mid).toEqual(way!.mid);
  }
});

test("rounder corners keep the same turns and label, and fit short segments", () => {
  const rects = tripRects(tidyTrip);
  const lines = [{ from: "talk", to: "left" }];
  const regular = route(lines, rects)[0]!;
  const round = route(lines, rects, undefined, 18)[0]!;
  expect(round.mid).toEqual(regular.mid);
  expect(regular.path).toContain("L16 522Q16 536");
  expect(round.path).toContain("L16 518Q16 536");
  expect(round.path).toEndWith("Q-415 536 -415 548L-415 560");
});

test("diagonals leaving the same corner nest in destination order", () => {
  const way = trip(tidyTrip);
  expect(way("bus").y + 10).toBeLessThanOrEqual(way("meal").y);
  expect(way("meal").y + 10).toBeLessThanOrEqual(way("dahl").y);
  expect(touches(way("meal").path, way("dahl").path)).toBe(false);
});

test("the hut stays on the near side across small theme size changes", () => {
  for (const width of [0, 6, 12]) for (let height = 0; height <= 12; height++) {
    const routes = trip(scattered, width, height);
    const way = routes("lanko");
    expect(way.x).toBe(0);
    expect(way.y).toBeGreaterThan(222 + height);
    expect(way.y).toBeLessThan(380);
    expect(way.path).toEndWith(" 580");
    expect(routes("directions").x).toBe(-1120 + width);
  }
});

test("the dahl and directions keep separate lanes between the meal and sauna", () => {
  const way = trip({ ...scattered, meal: [-520, -460, 300, 303], dahl: [-1520, -300, 300, 151], directions: [500, -160, 300, 106] });
  const lane = (to: string) => partsOf(way(to).path).find((p) => p.x < -800 && p.X > -220)!.y;
  for (const y of [lane("directions"), lane("dahl")]) {
    expect(y).toBeGreaterThan(-157);
    expect(y).toBeLessThan(-100);
  }
  expect(Math.abs(lane("directions") - lane("dahl"))).toBeGreaterThanOrEqual(10);
});

test("dragging the meal plan across the dahl line keeps it clear without flickering between sides", () => {
  const strip: Trip = { ...scattered, meal: [-805, -352, 300, 256], dahl: [-1520, -300, 300, 140], map: [-900, -40, 300, 228], sauna: [-480, -100, 300, 206] };
  const phone: Trip = { ...scattered, meal: [-805, -352, 300, 290] };
  // The captured drag ends farther along the canvas after accounting for zoom.
  for (const [boxes, dx, dy] of [[scattered, 120, 90], [scattered, 188, 132], [strip, 120, 90], [phone, 120, 90]] as const) {
    const [left, top, w, h] = boxes.meal!;
    let previous: boolean | undefined, changes = 0;
    for (let step = 0; step <= dx; step++) {
      const x = left - step, y = top + Math.round(step * dy / dx);
      const moved: Trip = { ...boxes, meal: [x, y, w, h] };
      const way = trip(moved);
      const parts = partsOf(way("dahl").path);
      const lanes = [...parts, ...partsOf(way("directions").path)];
      for (const [id, [x, y, w, h]] of Object.entries(moved)) {
        const behind = lanes.some((p) => p.x < x + w && p.X > x && p.y < y + h && p.Y > y);
        expect(behind, `${id} at step ${step}`).toBe(false);
      }
      const above = parts.find((p) => p.x <= x + w / 2 && p.X >= x + w / 2)!.y < y;
      if (previous !== undefined && previous !== above) changes++;
      previous = above;
    }
    expect(changes).toBeLessThanOrEqual(2);
  }
});

test("routing 200 lines while dragging one of 150 boxes stays interactive", () => {
  const rects = new Map(Array.from({ length: 150 }, (_, i) => [String(i), { x: (i % 15) * 400, y: Math.floor(i / 15) * 300, w: 300, h: 180 + i % 4 * 15 }]));
  const lines = Array.from({ length: 200 }, (_, i) => ({ from: String(i % 134), to: String(i % 134 + (i < 110 ? 1 : i < 180 ? 16 : 5)) }));
  const times = Array.from({ length: 11 }, (_, i) => {
    rects.get("67")!.x = 2800 + i;
    const start = performance.now();
    const ways = route(lines, rects);
    const elapsed = performance.now() - start;
    expect(ways.filter(Boolean)).toHaveLength(200);
    return elapsed;
  });
  // Leave headroom for the rest of the test suite running at the same time.
  expect(times.sort((a, b) => a - b)[5]).toBeLessThan(33);
});

test("a box goes to the closest corner of the grid that is free", () => {
  expect(snapped({ x: 35, y: -10, w: 100, h: 50 }, [])).toMatchObject({ x: 24, y: 0 });
  expect(snapped({ x: 35, y: -10, w: 100, h: 50 }, [], 12)).toMatchObject({ x: 36, y: -12 });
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

test("branches that go up from one conversation do not cross, in whichever order they were made", () => {
  const rects = new Map([["talk", { x: 440, y: 130, w: 370, h: 326 }], ["high", { x: 920, y: 0, w: 330, h: 163 }], ["low", { x: 920, y: 195, w: 330, h: 184 }]]);
  const lines = [{ from: "talk", to: "low", y: 239 }, { from: "talk", to: "high", y: 171 }];
  // The line that starts higher and ends higher turns first.
  const turn = (path: string) => Number(path.match(/Q(\d+)/)![1]);
  for (const flip of [false, true]) {
    const at = (rect: { x: number; y: number; w: number; h: number }) => (flip ? { ...rect, y: 1000 - rect.y - rect.h } : rect);
    const boxes = new Map([...rects].map(([id, rect]) => [id, at(rect)]));
    const some = lines.map((line) => ({ ...line, y: flip ? 326 - line.y : line.y }));
    const [low, high] = route(some, boxes);
    expect(turn(high!.path)).toBeLessThan(turn(low!.path));
    const [first, second] = route([...some].reverse(), boxes);
    expect([second!.path, first!.path]).toEqual([low!.path, high!.path]);
  }
});

test("a label moves along its line to where no box covers it, and stays in the middle when that is free", () => {
  const rects = new Map([["a", { x: 0, y: 0, w: 300, h: 150 }], ["b", { x: 900, y: 700, w: 300, h: 150 }], ["wall", { x: 520, y: 330, w: 160, h: 190 }]]);
  const way = (wide?: number) => route([{ from: "a", to: "b", drawn: true, wide }], rects)[0]!;
  const covered = ({ mid }: ReturnType<typeof way>, wide: number) => [...rects.values()].some((box) => mid.x + wide / 2 > box.x && mid.x - wide / 2 < box.x + box.w && mid.y + 10 > box.y && mid.y - 10 < box.y + box.h);
  expect(covered(way(), 90)).toBe(true);
  expect(covered(way(90), 90)).toBe(false);
  expect(way(90).path).toBe(way().path);
  rects.delete("wall");
  expect(way(90).mid).toEqual(way().mid);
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

test("a drawn line goes straight to its box behind what stands between, and several on one side stand apart", () => {
  const rects = new Map([["a", { x: 0, y: 0, w: 200, h: 300 }], ["wall", { x: 300, y: 0, w: 200, h: 300 }], ["b", { x: 600, y: 0, w: 200, h: 300 }], ["c", { x: 600, y: 500, w: 200, h: 300 }], ["under", { x: 0, y: 900, w: 200, h: 100 }]]);
  const [b, c, under] = route(["b", "c", "under"].map((to) => ({ from: "a", to, drawn: true })), rects).map((one) => one!);
  const ends = (path: string) => path.match(/-?[\d.]+/g)!.map(Number);
  expect([ends(b!.path)[0], ends(b!.path).at(-2)]).toEqual([200, 600]);
  // It never leaves the room between its two boxes.
  expect(ends(b!.path).filter((_, i) => i % 2 === 0).every((x) => x >= 200 && x <= 600)).toBe(true);
  expect(b!.y).toBeLessThan(c!.y);
  expect([ends(under!.path)[1], ends(under!.path).at(-1)]).toEqual([300, 900]);
});

test("groups that got wider make way for each other, and close ranks when they are organized", () => {
  // A compass: north over the middle, west and east beside it, south below.
  const tall = { w: 288, h: 800 };
  const was = { north: { x: 1000, y: 0, ...tall }, west: { x: 0, y: 1500, ...tall }, middle: { x: 1000, y: 1500, ...tall }, east: { x: 1340, y: 1500, ...tall }, south: { x: 1000, y: 4000, ...tall } };
  const blocks = Object.entries(was).map(([id, was]) => ({ id, was, w: 800, h: 500 }));
  for (const close of [false, true]) {
    const to = apart(blocks, close);
    const at = (id: string) => ({ ...to.get(id)!, w: 800, h: 500 });
    expect([at("north").x, at("south").x, at("west").y, at("east").y]).toEqual([at("middle").x, at("middle").x, at("middle").y, at("middle").y]);
    expect(at("west").x + 800).toBeLessThan(at("middle").x);
    expect(at("middle").x + 800).toBeLessThan(at("east").x);
    expect(at("north").y + 500).toBeLessThan(at("middle").y);
    expect(at("middle").y + 500).toBeLessThan(at("south").y);
    if (close) {
      expect(at("south").y - at("middle").y).toBeLessThan(700);
      // Doing it again changes nothing.
      expect(apart(blocks.map((one) => ({ ...one, was: at(one.id) })), true)).toEqual(to);
    } else expect(to.get("west")).toEqual({ x: 0, y: 1500 });
  }
});

test("the boxes of a group stand beside and below each other in a frame that holds them", () => {
  const { area, rects } = grouped(Array.from({ length: 6 }, (_, i) => ({ id: String(i), w: 264, h: 200 + i * 30 })));
  expect([...rects.values()].every((rect) => holds(area, rect))).toBe(true);
  expect(new Set([...rects.values()].map((rect) => rect.x)).size).toBeGreaterThan(1);
  expect(area.w / area.h).toBeGreaterThan(0.8);
  expect(rects.get("0")!.x).toBeLessThan(rects.get("1")!.x);
});
